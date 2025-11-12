// test-stt-ws.js
require('dotenv').config();
const WebSocket = require('ws');

const sttUrlBase = process.env.STT_URL;
const apikey = process.env.STT_APIKEY || 'MISSING';
if (!sttUrlBase || !apikey) {
  console.error('Missing STT_URL or STT_APIKEY in .env');
  process.exit(1);
}

function build(sttUrl) {
  const u = new URL(sttUrl);
  u.protocol = u.protocol.replace('http', 'wss');
  u.pathname = '/v1/recognize';
  u.searchParams.set('model', process.env.STT_MODEL || 'en-US_BroadbandModel');
  return u.toString();
}

const url = build(sttUrlBase);
const auth = 'Basic ' + Buffer.from('apikey:' + apikey).toString('base64');

console.log('Connecting to:', url);
console.log('Auth header starts (first 16 chars):', auth.slice(0,16) + '...');

const ws = new WebSocket(url, { headers: { Authorization: auth } });

ws.on('open', () => {
  console.log('CONNECTED to STT WS');
  ws.send(JSON.stringify({ action: 'start', 'content-type': 'audio/webm;codecs=opus', interim_results: true }));
  setTimeout(()=>{ console.log('closing'); ws.close(); }, 2500);
});
ws.on('message', (m) => {
  try { console.log('MSG:', JSON.parse(m.toString())); } catch(e) { console.log('MSG RAW:', m.toString().slice(0,200)); }
});
ws.on('error', (e) => console.error('WS ERROR:', e && e.stack ? e.stack : e));
ws.on('close', (code, reason) => console.log('CLOSED', code, reason && reason.toString()));
