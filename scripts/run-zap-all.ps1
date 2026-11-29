$ErrorActionPreference = 'Stop'

$baseUrl = if ($env:DAST_BASE_URL) { $env:DAST_BASE_URL.TrimEnd('/') } else { 'http://localhost:8055' }
$target = [Uri]$baseUrl
if ($target.Host -notin @('localhost', '127.0.0.1', '::1')) {
	throw 'ZAP target must use localhost, 127.0.0.1, or ::1.'
}

$reportDir = Join-Path (Get-Location) 'artifacts'
New-Item -ItemType Directory -Force -Path $reportDir | Out-Null
$dockerPath = $reportDir.Replace('\', '/')
$zapTarget = New-Object -TypeName System.UriBuilder -ArgumentList $target
$zapTarget.Host = 'host.docker.internal'
$zapBaseUrl = $zapTarget.Uri.AbsoluteUri.TrimEnd('/')
$logPath = Join-Path $reportDir 'zap-dast-all-scan.log'

docker run --rm -t -v "${dockerPath}:/zap/wrk/:rw" ghcr.io/zaproxy/zaproxy:stable zap-api-scan.py -t "$zapBaseUrl/server/specs/oas" -f openapi -r zap-dast-all.html -J zap-dast-all.json 2>&1 | Tee-Object -FilePath $logPath
$scanExit = $LASTEXITCODE
if ($scanExit -ge 3) {
	throw "OWASP ZAP API scan failed with exit code $scanExit. See $logPath."
}
if ($scanExit -eq 1) {
	throw "OWASP ZAP reported findings at its failure threshold. Review the reports in $reportDir."
}
if ($scanExit -eq 2) {
	Write-Warning "OWASP ZAP completed with warnings. Review the reports in $reportDir."
}
