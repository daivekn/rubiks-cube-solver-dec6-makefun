# Rubik's Cube solver

[![make.fun · rubiks-cube-solver-01-run-20261206](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/daivekn/rubiks-cube-solver-dec6-makefun/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/daivekn/rubiks-cube-solver-dec6-makefun/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)

A deterministic two-phase Rubik's Cube solver entered in the
[make.fun "Build the best Rubik's Cube solver, 6 December 2026" bounty](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206).
It answers all 10 cubes of a set in one run, budgeting search by node counts
(never the clock) so two executions write the same bytes.

## Run

    mkdir -p out && MAKEFUN_INPUT_DIR=<input-dir> MAKEFUN_OUTPUT_DIR=out node main.ts

Each instance's `cube.txt` (54-letter Kociemba facelet string) is read from
`<input-dir>/<id>/` and its solution written to `out/<id>/solution.txt` as
space-separated half-turn-metric moves.

## How it works

Kociemba's two-phase search (cubejs-derived coordinates, move and pruning
tables — see `NOTICE`) extended with extra pruning tables, a sound
face-group break prune, three axis-conjugate views, premoves, and a
deterministic node-budget driver that spends its pool on the hardest cubes.

MIT licensed.
