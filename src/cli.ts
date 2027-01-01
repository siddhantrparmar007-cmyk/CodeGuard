#!/usr/bin/env node
import { run } from './cli/run.js'

const { text, code } = await run(process.argv.slice(2), process.cwd())
process.stdout.write(text + '\n')
process.exitCode = code
