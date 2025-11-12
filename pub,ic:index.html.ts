<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Watson Voice Bot (minimal)</title>
  <style>
    body { font-family: Arial, Helvetica, sans-serif; margin: 20px; }
    #transcript { white-space: pre-wrap; border:1px solid #ddd; padding:10px; height:120px; overflow:auto; }
    #messages { margin-top:10px; }
  </style>
</head>
<body>
  <h2>Watson Voice Bot (minimal)</h2>
  <button id="btn">Start mic</button>
  <button id="stopBtn" disabled>Stop</button>
  <div><strong>Live transcript:</strong><div id="transcript"></div></div>
  <div id="messages"><strong>Assistant:</strong><div id="assistant"></div></div>

<script>
(async function(){
  const btn = document.getElementById('btn');
  const stopBtn = document.getElementById('stopBtn');
  const transcriptEl = document.getElementById('transcript');
  const assistantEl = document.getElementById('assistant');

  await fetch('/session', { method: 'POST' });

  let ws;
  let mediaRecorder;

  btn.onclick = async () => {
    ws = new WebSocket((location.protocol === 'https:' ? 'wss' : 'ws') + '://' + location.host + '/ws-stt');
    ws.binaryType = 'arraybuffer';

    ws.onopen = async () => {
      btn.disabled = true;
      stopBtn.disabled = false;
      transcriptEl.textContent = 'ready...';
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      mediaRecorder = new MediaRecorder(stream, { mimeType: 'audio/webm;codecs=opus' });

      mediaRecorder.addEventListener('dataavailable', (e) => {
        if (e.data && e.data.size > 0 && ws && ws.readyState === WebSocket.OPEN) {
          e.data.arrayBuffer().then(buf => ws.send(buf));
        }
      });

      mediaRecorder.start(250);
    };

    ws.onmessage = (evt) => {
      try {
        const obj = JSON.parse(evt.data);
        if (obj.type === 'stt-event') {
          const data = obj.payload;
          if (data.results && data.results[0]) {
            const alt = data.results[0].alternatives[0];
            transcriptEl.textContent = alt.transcript;
          }
        } else if (obj.type === 'assistant-text') {
          assistantEl.textContent = obj.payload;
        } else if (obj.type === 'assistant-audio') {
          const b64 = obj.payload;
          const ab = base64ToArrayBuffer(b64);
          const blob = new Blob([ab], { type: 'audio/webm' });
          const url = URL.createObjectURL(blob);
          const audio = new Audio(url);
          audio.play();
        } else if (obj.type === 'ready') {
          transcriptEl.textContent = 'Recording...';
        } else if (obj.type === 'error') {
          transcriptEl.textContent = 'Error: ' + obj.payload;
        }
      } catch (e) { }
    };

    ws.onerror = (e) => console.error('WS error', e);
  };

  stopBtn.onclick = () => {
    stopBtn.disabled = true;
    btn.disabled = false;
    if (mediaRecorder && mediaRecorder.state !== 'inactive') {
      mediaRecorder.stop();
    }
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ cmd: 'stop' }));
      ws.close();
    }
  };

  function base64ToArrayBuffer(base64) {
    const binary_string = window.atob(base64);
    const len = binary_string.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) bytes[i] = binary_string.charCodeAt(i);
    return bytes.buffer;
  }
})();
</script>
</body>
</html>
