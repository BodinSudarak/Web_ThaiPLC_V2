@echo off
chcp 65001 >nul
cd /d "%~dp0"
if not exist "data\ca-bundle.pem" (
  node -e "const fs=require('fs'),tls=require('tls');fs.mkdirSync('data',{recursive:true});fs.writeFileSync('data/ca-bundle.pem',tls.rootCertificates.join('\n')+'\n');"
)
set "SSL_CERT_FILE=%~dp0data\ca-bundle.pem"
echo ======================================================
echo  กำลังเปิด Cloudflare Tunnel ไปยัง http://127.0.0.1:8090
echo ======================================================
where cloudflared >nul 2>&1
if %errorlevel%==0 (
  cloudflared tunnel --url http://127.0.0.1:8090
) else (
  npx.cmd --yes cloudflared tunnel --url http://127.0.0.1:8090
)
pause
