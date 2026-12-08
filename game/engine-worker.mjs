import { parentPort, workerData } from 'node:worker_threads'
import { createRules } from './rules.mjs'

const { mode, board, side, level } = workerData
parentPort.postMessage(createRules(mode).pick(board, side, level))
