# build-engine.ps1
# Rebuilds src\solver\nec2c.wasm from the C source in engine\nec2c.
# You only need this if you change the C code. A ready-made copy is included.
#
# One-time setup (Python required):   pip install ziglang==0.17.1
# "Zig" is a programming language whose toolkit includes a C compiler that can
# output WebAssembly, the machine-code format web browsers can run.

$ErrorActionPreference = 'Stop'                  # stop at the first error
Set-Location (Join-Path $PSScriptRoot 'nec2c')   # $PSScriptRoot = this script's folder

$sources = 'calculations.c','geometry.c','input.c','matrix.c','network.c','shared.c',
           'fields.c','ground.c','main.c','misc.c','radiation.c','somnec.c'

# -target wasm32-wasi  build for WebAssembly, not for Windows
# -O3                  optimize for speed
# -s                   leave out debugging information, so the file is smaller
python -m ziglang cc -target wasm32-wasi -O3 -s `
  -D_WASI_EMULATED_PROCESS_CLOCKS '-DPACKAGE_STRING=\"nec2c 1.3\"' `
  @sources -o ..\..\src\solver\nec2c.wasm `
  -lwasi-emulated-process-clocks -lm '-Wl,-z,stack-size=1048576'

if ($LASTEXITCODE -ne 0) { throw 'The engine did not compile.' }
Write-Host 'Built src\solver\nec2c.wasm'
