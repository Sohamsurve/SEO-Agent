import {spawn,spawnSync} from 'node:child_process';
import {existsSync} from 'node:fs';
if(process.argv.includes('--dev')||!existsSync('dist/index.html')){const r=spawnSync('npm',['run','build'],{stdio:'inherit'});if(r.status!==0)process.exit(1)}
const children=['server/app.js','server/worker.js'].map(file=>spawn(process.execPath,[file],{stdio:'inherit'}));
let ending=false;function stop(code){if(ending)return;ending=true;for(const child of children)child.kill();process.exitCode=code}
children.forEach(c=>c.on('exit',code=>stop(code??1)));process.on('SIGTERM',()=>stop(0));process.on('SIGINT',()=>stop(0));
