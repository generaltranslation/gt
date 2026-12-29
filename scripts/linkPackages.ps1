# PowerShell script to link packages on Windows
$ErrorActionPreference = "Stop"

Write-Output "Linking packages on Windows..."


# Link packages to tests/apps/next/base
Set-Location tests/apps/next/base
pnpm link ..\..\..\..\packages\javascript\next
pnpm link ..\..\..\..\packages\javascript\react
pnpm link ..\..\..\..\packages\javascript\core
pnpm link ..\..\..\..\packages\javascript\supported-locales
Set-Location ../../../..

# Link packages to tests/apps/next/general-cases
Set-Location tests/apps/next/general-cases
pnpm link ..\..\..\..\packages\javascript\next
pnpm link ..\..\..\..\packages\javascript\react
pnpm link ..\..\..\..\packages\javascript\core
pnpm link ..\..\..\..\packages\javascript\supported-locales
Set-Location ../../../..

Write-Output "✅ Package linking completed on Windows"