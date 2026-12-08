import { parentPort, workerData } from 'node:worker_threads'
import { createRules } from './rules.mjs'

import { pickVariant } from './variants/index.mjs'

const { mode, board, side, level, variant } = workerData
parentPort.postMessage(variant ? pickVariant(mode, variant, level) : createRules(mode).pick(board, side, level))
