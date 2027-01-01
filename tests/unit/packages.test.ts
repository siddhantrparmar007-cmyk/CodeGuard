import { describe, expect, it } from 'vitest'
import { analyze } from '../../src/analyzers/index.js'
import { parseConfig } from '../../src/config/index.js'

const policy = parseConfig({
  version: 1,
  architecture: {
    layers: [
      { name: 'ui', patterns: ['**/ui/**'], forbidImportsFrom: ['storage'] },
      { name: 'storage', patterns: ['**/storage/**'] },
    ],
  },
})

function scan(snapshot: Record<string, string>, config = parseConfig({ version: 1 })) {
  return analyze(Object.keys(snapshot), (path) => snapshot[path], config)
}

describe('Go imports', () => {
  it('maps a grouped package import to production sources with the original line number', async () => {
    const from = 'service/ui/screen.go'
    const { edges, findings } = await scan(
      {
        'service/go.mod': 'module "example.org/service" // root\n\ngo 1.22\n',
        [from]: [
          'package ui',
          '// import "example.org/service/storage"',
          'import (',
          '  "fmt"',
          '  db "example.org/service/storage"',
          '  _ "example.org/service-v2/storage"',
          ')',
          'var sample = "example.org/service/storage"',
          '',
        ].join('\n'),
        'service/storage/query.go': 'package storage\n',
        'service/storage/db.go': 'package storage\n',
        'service/storage/db_test.go': 'package storage_test\n',
        'service/storage/_ignored.go': 'package ignored\n',
      },
      policy,
    )
    expect(edges).toEqual([
      { from, to: 'service/storage/db.go', line: 5 },
      { from, to: 'service/storage/query.go', line: 5 },
    ])
    expect(findings).toHaveLength(2)
    for (const finding of findings)
      expect(finding).toMatchObject({ rule: 'architecture.forbidden-import', path: from, line: 5 })
  })

  it('resolves nested modules by longest prefix and reads each module once', async () => {
    const files: Record<string, string> = {
      'go.mod': 'module local\n',
      'pkg/go.mod': 'module local/extra\n',
      'pkg/main.go': 'package extra\n',
      'cmd/a.go': 'package main\nimport _ `local/extra`\n',
      'cmd/b.go': 'package main\nimport . "local/extra"\n',
    }
    const reads: string[] = []
    const { edges, findings } = await analyze(
      Object.keys(files),
      (path) => {
        reads.push(path)
        return files[path]
      },
      parseConfig({ version: 1 }),
    )
    expect(edges.map((edge) => edge.to)).toEqual(['pkg/main.go', 'pkg/main.go'])
    expect(findings).toEqual([])
    expect(reads.filter((path) => path.endsWith('go.mod')).sort()).toEqual(['go.mod', 'pkg/go.mod'])
  })

  it('reports unresolved, ambiguous and unsafe imports without copying specifiers', async () => {
    const result = await scan({
      'go.mod': 'module local\n',
      'one/go.mod': 'module duplicate\n',
      'two/go.mod': 'module duplicate\n',
      'main.go':
        'package main\nimport "local/secret"\nimport "duplicate/pkg"\nimport "../secret"\n',
    })
    expect(result.findings.map((f) => f.rule)).toEqual([
      'resolution.unresolved',
      'resolution.unsupported',
      'resolution.outside',
    ])
    expect(JSON.stringify(result)).not.toContain('secret')
  })

  it('flags incomplete coverage with an unreadable module manifest', async () => {
    const result = await analyze(
      ['go.mod', 'cmd/app.go'],
      (path) => (path === 'go.mod' ? undefined : 'package main\nimport "example.org/local/pkg"\n'),
      parseConfig({ version: 1 }),
    )
    expect(result.findings).toMatchObject([
      { rule: 'resolution.unsupported', path: 'cmd/app.go', line: 2 },
    ])
  })
})

describe('Java imports', () => {
  it('resolves explicit, nested, static and on-demand imports under conventional source roots', async () => {
    const from = 'src/test/java/com/app/ui/Test.java'
    const store = 'src/main/java/com/app/storage/Store.java'
    const other = 'src/main/java/com/app/storage/Values.java'
    const { edges, findings } = await scan(
      {
        [from]: [
          'package com.app.ui;',
          'import java.util.List;',
          '// import com.app.storage.Store;',
          'import com.app.storage.Store;',
          'import com.app.storage.Store.Entry;',
          'import static com.app.storage.Store.get;',
          'import static com.app.storage.Store.*;',
          'import com /* comment */ .app.storage.*;',
          'class Test {}',
        ].join('\n'),
        [store]: 'package com.app.storage; public class Store {}',
        [other]: 'package com.app.storage; public class Values {}',
        'src/main/java/com/app/storage/package-info.java': 'package com.app.storage;',
      },
      policy,
    )
    expect(edges).toEqual([
      ...[4, 5, 6, 7, 8].map((line) => ({ from, to: store, line })),
      { from, to: other, line: 8 },
    ])
    expect(findings).toHaveLength(edges.length)
    for (const finding of findings) expect(finding.rule).toBe('architecture.forbidden-import')
  })

  it('keeps duplicate qualified names ambiguous and reports missing local classes', async () => {
    const result = await scan({
      'src/org/app/View.java':
        'package org.app;\nimport org.app.Store;\nimport org.app.Missing;\nimport org.app.*;\nclass View {}',
      'one/src/main/java/org/app/Store.java': 'package org.app; class Store {}',
      'two/src/main/java/org/app/Store.java': 'package org.app; class Store {}',
    })
    expect(result.edges).toEqual([])
    expect(result.findings.map((f) => f.rule)).toEqual([
      'resolution.unsupported',
      'resolution.unresolved',
      'resolution.unsupported',
    ])
    expect(JSON.stringify(result)).not.toContain('Missing')
  })

  it('limits package expansion and reports the coverage gap', async () => {
    const files: Record<string, string> = {
      'View.java': 'import local.storage.*; class View {}',
    }
    for (let i = 0; i < 65; i++)
      files['local/storage/Table' + i + '.java'] = 'package local.storage; class Table' + i + ' {}'
    const result = await scan(files)
    expect(result.edges).toEqual([])
    expect(result.findings).toMatchObject([{ rule: 'resolution.unsupported', line: 1 }])
  })
})
