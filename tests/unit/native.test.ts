import { expect, it } from 'vitest'
import { analyze } from '../../src/analyzers/index.js'
import { parseConfig } from '../../src/config/index.js'

function scan(snapshot: Record<string, string>, enforce = false) {
  const layers = enforce
    ? [
        { name: 'ui', patterns: ['src/ui/**'], forbidImportsFrom: ['data'] },
        { name: 'data', patterns: ['src/data/**'] },
      ]
    : []
  return analyze(
    Object.keys(snapshot),
    (path) => snapshot[path],
    parseConfig({ version: 1, architecture: { layers } }),
  )
}

it('checks quoted C and C++ headers through the same boundary policy', async () => {
  const result = await scan(
    {
      'src/ui/app.c': '// #include "ignored.h"\n#include "../data/db.h"\n',
      'src/ui/view.cpp': '#include <string>\n# include "../data/api.hpp"\n',
      'src/data/api.hpp': '#include "db.h"\n',
      'src/data/db.h': '#pragma once\n',
    },
    true,
  )
  expect(result.edges).toEqual([
    { from: 'src/data/api.hpp', to: 'src/data/db.h', line: 1 },
    { from: 'src/ui/app.c', to: 'src/data/db.h', line: 2 },
    { from: 'src/ui/view.cpp', to: 'src/data/api.hpp', line: 2 },
  ])
  expect(result.findings).toMatchObject([
    { rule: 'architecture.forbidden-import', line: 2, path: 'src/ui/app.c' },
    { rule: 'architecture.forbidden-import', line: 2, path: 'src/ui/view.cpp' },
  ])
})

it('reports header macros, missing files, excluded headers and escapes', async () => {
  const result = await scan({
    'app.cpp':
      '#include SOME_HEADER\n#include "private.h"\n#include "build/config.h"\n#include "../private.hpp"\n',
    'build/config.h': '',
  })
  expect(result.findings.map((f) => f.rule)).toEqual([
    'resolution.unsupported',
    'resolution.unresolved',
    'resolution.excluded',
    'resolution.outside',
  ])
  expect(JSON.stringify(result)).not.toContain('private')
})

it('follows PHP literals and source-directory joins without evaluating code', async () => {
  const result = await scan(
    {
      'src/ui/view.php': [
        '<?php',
        '// include "ignore.php";',
        "require_once __DIR__ . '/../data/db.php';",
        'require (dirname(__FILE__) . "/../data/db.php");',
        "include '../data/db.php';",
        'include_once("part.php");',
      ].join('\n'),
      'src/ui/part.php': '<?php echo 1;',
      'src/data/db.php': '<?php',
    },
    true,
  )
  expect(result.edges.map((e) => e.line)).toEqual([3, 4, 5, 6])
  expect(result.findings.map((f) => f.rule)).toEqual(Array(3).fill('architecture.forbidden-import'))
})

it('distinguishes ambiguous PHP literals from anchored and root-relative references', async () => {
  const result = await scan({
    'src/app.php': `<?php
include 'shared.php';
require __DIR__ . '/shared.php';
include dirname(__DIR__) . '/shared.php';
require 'boot.php';`,
    'src/shared.php': '<?php',
    'shared.php': '<?php',
    'boot.php': '<?php',
  })
  expect(result.findings).toMatchObject([{ rule: 'resolution.unsupported', line: 2 }])
  expect(result.edges.map((e) => e.to)).toEqual(['src/shared.php', 'shared.php', 'boot.php'])
})

it('reports dynamic PHP includes, stream wrappers and unknown local targets without leaking paths', async () => {
  const result = await scan({
    'index.php': `<?php
require $secret;
require "src/$secret.php";
include 'php://secret';
include 'secret.php';
require_once __DIR__ . '/../secret.php';`,
  })
  expect(result.findings.map((f) => f.rule)).toEqual([
    'resolution.unsupported',
    'resolution.unsupported',
    'resolution.unsupported',
    'resolution.unresolved',
    'resolution.outside',
  ])
  expect(JSON.stringify(result)).not.toContain('secret')
})

it('resolves Rust file modules, inline scopes, aliases, parent imports and grouped uses', async () => {
  const result = await scan(
    {
      'src/lib.rs':
        'pub mod data;\nmod ui;\nmod inner {mod child;}\n#[path = "alt.rs"] mod custom;',
      'src/alt.rs': '',
      'src/inner/child.rs': '',
      'src/ui/mod.rs': [
        'use std::io;',
        'pub use crate::data::{Item, Other as Alias};',
        'mod view;',
        'use self::view::*;',
        'use super::data::Item;',
        'use crate::{data::Item, ui::view::Render};',
      ].join('\n'),
      'src/ui/view.rs': 'mod child;\nuse super::*;',
      'src/ui/view/child.rs': '',
      'src/data/mod.rs': '',
    },
    true,
  )
  expect(result.edges.map((e) => e.to)).toEqual([
    'src/data/mod.rs',
    'src/ui/mod.rs',
    'src/inner/child.rs',
    'src/alt.rs',
    'src/data/mod.rs',
    'src/ui/view.rs',
    'src/ui/view.rs',
    'src/data/mod.rs',
    'src/data/mod.rs',
    'src/ui/view.rs',
    'src/ui/view/child.rs',
    'src/ui/mod.rs',
  ])
  expect(result.findings.map((f) => [f.rule, f.line])).toEqual(
    [2, 5, 6].map((line) => ['architecture.forbidden-import', line]),
  )
})

it('keeps conflicting Rust layouts, unresolved local modules and out-of-root paths explicit', async () => {
  const result = await scan({
    'src/lib.rs':
      'mod db;\nmod secret;\nuse crate::unknown::Thing;\nuse external::API;\n#[path="../../secret.rs"] mod other;',
    'src/db.rs': '',
    'src/db/mod.rs': '',
  })
  expect(result.edges).toEqual([])
  expect(result.findings.map((f) => f.rule)).toEqual([
    'resolution.unsupported',
    'resolution.unresolved',
    'resolution.unresolved',
    'resolution.outside',
  ])
  expect(JSON.stringify(result)).not.toContain('secret')
})
