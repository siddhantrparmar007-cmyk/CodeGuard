import { describe, expect, it } from 'vitest'
import { analyze } from '../../src/analyzers/index.js'
import { parseConfig } from '../../src/config/index.js'

function scan(sources: Record<string, string>, layers = false) {
  const config = parseConfig({
    version: 1,
    architecture: {
      layers: layers
        ? [
            { name: 'ui', patterns: ['**/ui/**'], forbidImportsFrom: ['data'] },
            { name: 'data', patterns: ['**/data/**'] },
          ]
        : [],
    },
  })
  return analyze(Object.keys(sources), (path) => sources[path], config)
}

describe('Python imports', () => {
  it('follows direct importlib aliases and prefers implementations over sibling stubs', async () => {
    const result = await scan({
      'entry.py': [
        'import importlib as modules',
        'from importlib import import_module as resolve',
        'modules.import_module("pkg")',
        'resolve("pkg")',
        'resolve(name)',
      ].join('\n'),
      'src/pkg.py': '',
      'src/pkg.pyi': '',
    })
    expect(result.edges.map(({ to, line }) => [line, to])).toEqual([
      [3, 'src/pkg.py'],
      [4, 'src/pkg.py'],
    ])
    expect(result.findings).toMatchObject([{ line: 5, rule: 'resolution.unsupported' }])
  })

  it('resolves nested source roots, package initializers, submodules and relative imports', async () => {
    const root = 'services/store/src/'
    const result = await scan(
      {
        [root + 'ui/order.py']: [
          '# from data import db',
          'import os, data.db as db',
          'from data.db import load, persist',
          'from ..data import (db as database,)',
          'from . import helper',
          'from data import *',
          'importlib.import_module("data.db")',
          'import external_package',
        ].join('\n'),
        [root + 'data/db.py']: '',
        [root + 'data/__init__.py']: '',
        [root + 'ui/helper.py']: '',
      },
      true,
    )
    expect(result.edges.map(({ to, line }) => [line, to])).toEqual([
      [2, root + 'data/db.py'],
      [3, root + 'data/db.py'],
      [4, root + 'data/db.py'],
      [5, root + 'ui/helper.py'],
      [6, root + 'data/__init__.py'],
      [7, root + 'data/db.py'],
    ])
    expect(result.findings.map((f) => f.rule)).toEqual(
      Array(5).fill('architecture.forbidden-import'),
    )
  })

  it('reports ambiguity, missing local modules and unsupported loaders without exposing arguments', async () => {
    const result = await scan({
      'app.py': [
        'import pkg',
        'from . import missing',
        'from ..outside import secret',
        '__import__(secret)',
        'importlib.import_module(f"secret_{name}")',
        'import pkg.missing',
      ].join('\n'),
      'src/pkg.py': '',
      'pkg.py': '',
    })
    expect(result.edges).toEqual([])
    expect(result.findings.map((f) => f.rule)).toEqual([
      'resolution.unsupported',
      'resolution.unresolved',
      'resolution.outside',
      'resolution.unsupported',
      'resolution.unsupported',
      'resolution.unresolved',
    ])
    expect(JSON.stringify(result)).not.toContain('secret')
  })
})

describe('Ruby imports', () => {
  it('checks literal require_relative and local lib imports while ignoring gems, comments and unrelated methods', async () => {
    const result = await scan(
      {
        'services/store/ui/orders.rb': [
          "# require_relative 'fake'",
          "require_relative '../data/db'",
          'Kernel.require("data/model.rb")',
          "require 'json'",
          "other.require 'custom'",
          "require './init'",
        ].join('\n'),
        'services/store/data/db.rb': '',
        'services/store/lib/data/model.rb': '',
        'init.rb': '',
      },
      true,
    )
    expect(result.edges.map(({ to, line }) => [line, to])).toEqual([
      [2, 'services/store/data/db.rb'],
      [3, 'services/store/lib/data/model.rb'],
      [6, 'init.rb'],
    ])
    expect(result.findings.map((f) => f.rule)).toEqual(
      Array(2).fill('architecture.forbidden-import'),
    )
  })

  it('warns for missing, escaped, ambiguous or computed paths without interpolating them', async () => {
    const result = await scan({
      'main.rb': [
        "require_relative 'missing'",
        "require_relative '../secret'",
        'require_relative "secret/#{name}"',
        'require File.expand_path("secret", __dir__)',
        'require "ambiguous"',
      ].join('\n'),
      'lib/ambiguous.rb': '',
      'ambiguous.rb': '',
    })
    expect(result.edges).toEqual([])
    expect(result.findings.map((f) => f.rule)).toEqual([
      'resolution.unresolved',
      'resolution.outside',
      'resolution.unsupported',
      'resolution.unsupported',
      'resolution.unsupported',
    ])
    expect(JSON.stringify(result)).not.toContain('secret')
  })
})
