@echo off
REM Windows shim for PayloadsAllTheThings - UTF-8 corpus lookup
setlocal
set "PYTHONUTF8=1"
set "TOOLDIR=%USERPROFILE%\.agents\tools\PayloadsAllTheThings"
if not exist "%TOOLDIR%" (
  echo [payloads] repo tidak ditemukan di %TOOLDIR% 1>&2
  exit /b 1
)
python -c "import os,sys; root=sys.argv[1]; args=sys.argv[2:]; skip={'.git','.github'}; sys.stdout.reconfigure(encoding='utf-8',errors='replace'); print('\n'.join(sorted(d for d in os.listdir(root) if os.path.isdir(os.path.join(root,d)) and d not in skip))) if not args else (print(open(os.path.join(root,args[0]),encoding='utf-8',errors='replace').read()) if os.path.isfile(os.path.join(root,args[0])) else print('\n'.join(sorted(os.path.relpath(os.path.join(r,f),root) for r,ds,fs in os.walk(root) for f in fs if '.git' not in r.split(os.sep) and all(a.lower() in os.path.join(r,f).lower() for a in args)))))" "%TOOLDIR%" %*
exit /b %ERRORLEVEL%
