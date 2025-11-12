// server.js
require('dotenv').config();
const express = require('express');
const cors = require('cors');
const { WebSocketServer } = require('ws');
const WebSocket = require('ws');
const { IamAuthenticator } = require('ibm-cloud-sdk-core');
const AssistantV2 = require('ibm-watson/assistant/v2');
const TextToSpeechV1 = require('ibm-watson/text-to-speech/v1');
const stream = require('stream');

const PORT = process.env.PORT || 3000;
const app = express();

app.use(cors());
app.use(express.json());
app.use(express.static('public'));

// --- IBM SDK clients ---
const assistant = new AssistantV2({
  version: '2024-12-01',
  authenticator: new IamAuthenticator({ apikey: process.env.ASSISTANT_APIKEY }),
  serviceUrl: process.env.ASSISTANT_URL,
});

const tts = new TextToSpeechV1({
  authenticator: new IamAuthenticator({ apikey: process.env.TTS_APIKEY }),
  serviceUrl: process.env.TTS_URL,
});

// --- create Assistant session endpoint ---
app.post('/session', async (req, res) => {
  try {
    const resp = await assistant.createSession({ assistantId: process.env.ASSISTANT_ID });
    return res.json({ sessionId: resp.result.session_id });
  } catch (e) {
    console.error('createSession error', e);
    return res.status(500).json({ error: e.message || e.toString() });
  }
});

// --- Start server ---
const server = app.listen(PORT, () => console.log(`Server listening ${PORT}`));
const wss = new WebSocketServer({ server, path: '/ws-stt' });

// --- Handle WebSocket connections from browser ---
wss.on('connection', (ws, req) => {
  console.log('Client WS connected');

  const sttUrl = buildSttWsUrl(process.env.STT_URL);
  const auth = 'Basic ' + Buffer.from('apikey:' + process.env.STT_APIKEY).toString('base64');
  const sttWs = new WebSocket(sttUrl, { headers: { Authorization: auth } });

  sttWs.on('open', () => {
    console.log('Connected to STT WebSocket');
    sttWs.send(JSON.stringify({
      action: 'start',
      'content-type': 'audio/wav',


      interim_results: true,
      continuous: true
    }));
    ws.send(JSON.stringify({ type: 'ready' }));
  });

  // handle messages from STT service
  sttWs.on('message', async (msg) => {
    try {
      const data = JSON.parse(msg.toString());
      ws.send(JSON.stringify({ type: 'stt-event', payload: data }));

      const results = data.results;
      if (Array.isArray(results) && results[0] && results[0].final) {
        const text = results[0].alternatives[0].transcript.trim();
        console.log('Final transcript:', text);

        try {
          const assistantResp = await assistant.message({
            assistantId: process.env.ASSISTANT_ID,
            sessionId: (await assistant.createSession({ assistantId: process.env.ASSISTANT_ID })).result.session_id,
            input: { message_type: 'text', text }
          });

          const output = assistantResp.result.output;
          let assistantText = '';
          if (output && output.generic && output.generic.length) {
            assistantText = output.generic.map(g => g.text).join('\n');
          }

          ws.send(JSON.stringify({ type: 'assistant-text', payload: assistantText }));

          if (assistantText) {
            const synthParams = {
              text: assistantText,
              accept: 'audio/webm;codecs=opus',
              voice: 'en-US_AllisonV3Voice',
            };
            const ttsStream = await tts.synthesize(synthParams);
            const buffer = await streamToBuffer(ttsStream.result);
            ws.send(JSON.stringify({ type: 'assistant-audio', payload: buffer.toString('base64') }));
          }
        } catch (err) {
          console.error('Assistant/TTS error', err);
          ws.send(JSON.stringify({ type: 'error', payload: 'Assistant/TTS error: ' + err.message }));
        }
      }
    } catch (e) {
      console.error('Error parsing STT message', e);
    }
  });

  // handle binary audio from browser
  ws.on('message', (data, isBinary) => {
    try {
      if (!isBinary) {
        const obj = JSON.parse(data.toString());
        if (obj && obj.cmd === 'stop') {
          sttWs.send(JSON.stringify({ action: 'stop' }));
          return;
        }
      } else {
        sttWs.send(data);
      }
    } catch (e) {
      console.error('WS parse error', e);
    }
  });

  ws.on('close', () => {
    console.log('Client WS closed');
    try { sttWs.close(); } catch (e) {}
  });

  // error and close handlers
  sttWs.on('error', (e) => {
    console.error('🔴 STT WS error:', e && e.message ? e.message : e);
    try {
      ws.send(JSON.stringify({ type: 'error', payload: 'STT WS error: ' + (e.message || e.toString()) }));
    } catch (_) {}
  });

  sttWs.on('close', (code, reason) => {
    console.error('🔴 STT WS closed code=', code, 'reason=', reason && reason.toString());
    try {
      ws.send(JSON.stringify({ type: 'error', payload: 'STT WS closed: ' + code }));
    } catch (_) {}
  });
});

// --- Helper functions ---
function buildSttWsUrl(sttUrl) {
  const u = new URL(sttUrl);
  u.protocol = u.protocol.replace('http', 'wss');
  u.pathname = '/v1/recognize';
  u.searchParams.set('model', process.env.STT_MODEL || 'en-US_BroadbandModel');
  return u.toString();
}

function streamToBuffer(readable) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    readable.on('data', (c) => chunks.push(c));
    readable.on('end', () => resolve(Buffer.concat(chunks)));
    readable.on('error', reject);
  });
}

