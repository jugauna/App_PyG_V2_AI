# App PyG V2 — desarrollo: API FastAPI + frontend Vite
# Uso: .\run-app.ps1
#
# Este script asegura:
# - .venv con dependencias de requirements.txt
# - npm install en frontend/ cuando falta node_modules (o package-lock más nuevo)
# - .env con OPENAI_API_KEY no vacía (si falta .env, copia desde .env.example)

$ErrorActionPreference = "Stop"
$Root = $PSScriptRoot
Set-Location $Root

function Test-OpenAiKeyInEnvFile {
    param([string]$EnvPath)
    if (-not (Test-Path $EnvPath)) { return $false }
    foreach ($line in Get-Content $EnvPath -Encoding UTF8) {
        $t = $line.Trim()
        if ($t -eq "" -or $t.StartsWith("#")) { continue }
        $eq = $t.IndexOf("=")
        if ($eq -lt 0) { continue }
        $name = $t.Substring(0, $eq).Trim()
        $val = $t.Substring($eq + 1).Trim().Trim('"').Trim("'")
        if ($name -eq "OPENAI_API_KEY" -and $val.Length -gt 0) {
            return $true
        }
    }
    return $false
}

function Ensure-DotEnv {
    $envFile = Join-Path $Root ".env"
    $example = Join-Path $Root ".env.example"
    if (-not (Test-Path $envFile)) {
        if (Test-Path $example) {
            Copy-Item $example $envFile
            Write-Host "Se creó .env desde .env.example. Completá OPENAI_API_KEY y volvé a ejecutar el script." -ForegroundColor Yellow
        } else {
            Write-Error "No existe .env ni .env.example. Creá .env en la raíz con OPENAI_API_KEY=tu_clave."
        }
        Write-Error "Falta OPENAI_API_KEY en .env. Editá el archivo en la raíz del proyecto."
    }
    if (-not (Test-OpenAiKeyInEnvFile $envFile)) {
        Write-Error "OPENAI_API_KEY no está definida o está vacía en .env. Es obligatoria para el agente SQL."
    }
}

function Ensure-PythonVenv {
    $venvPy = Join-Path $Root ".venv\Scripts\python.exe"
    $req = Join-Path $Root "requirements.txt"
    if (-not (Test-Path $req)) {
        Write-Error "No se encontró requirements.txt en $Root"
    }
    if (-not (Test-Path $venvPy)) {
        Write-Host "Creando entorno virtual .venv..." -ForegroundColor Yellow
        $py = Get-Command python -ErrorAction SilentlyContinue
        if (-not $py) {
            Write-Error "No se encontró 'python' en PATH. Instalá Python 3.12+ y reintentá."
        }
        & python -m venv (Join-Path $Root ".venv")
        if (-not (Test-Path $venvPy)) {
            Write-Error "No se pudo crear .venv"
        }
    }
    Write-Host "Comprobando dependencias Python (requirements.txt)..." -ForegroundColor DarkGray
    & $venvPy -m pip install --upgrade pip
    & $venvPy -m pip install -r $req
}

function Ensure-FrontendDeps {
    $fe = Join-Path $Root "frontend"
    $nm = Join-Path $fe "node_modules"
    $lock = Join-Path $fe "package-lock.json"
    $needInstall = -not (Test-Path $nm)
    if (-not $needInstall -and (Test-Path $lock)) {
        $nmTime = (Get-Item $nm).LastWriteTimeUtc
        $lockTime = (Get-Item $lock).LastWriteTimeUtc
        if ($lockTime -gt $nmTime) { $needInstall = $true }
    }
    if ($needInstall) {
        Write-Host "Instalando dependencias del frontend (npm install)..." -ForegroundColor Yellow
        Push-Location $fe
        try {
            npm install
        } finally {
            Pop-Location
        }
    }
}

Ensure-DotEnv
Ensure-PythonVenv
Ensure-FrontendDeps

$VenvUvicorn = Join-Path $Root ".venv\Scripts\uvicorn.exe"
if (-not (Test-Path $VenvUvicorn)) {
    Write-Error "uvicorn no está disponible en .venv tras pip install. Revisá requirements.txt."
}

$backend = Start-Process -FilePath $VenvUvicorn -ArgumentList @(
    "main:app",
    "--reload",
    "--host", "127.0.0.1",
    "--port", "8000"
) -WorkingDirectory $Root -PassThru -WindowStyle Normal

Write-Host "Backend: http://127.0.0.1:8000  (docs: /docs)" -ForegroundColor Cyan
Start-Sleep -Seconds 1

try {
    Set-Location (Join-Path $Root "frontend")
    Write-Host "Frontend: http://127.0.0.1:5173  (proxy /api -> 8000)" -ForegroundColor Cyan
    npm run dev
}
finally {
    if ($backend -and -not $backend.HasExited) {
        Stop-Process -Id $backend.Id -Force -ErrorAction SilentlyContinue
    }
    Set-Location $Root
}
