// extension/src/background/offscreen/stt.ts
var SR = globalThis.SpeechRecognition ?? globalThis.webkitSpeechRecognition;
var recognition = null;
function report(message) {
  chrome.runtime.sendMessage(message).catch(() => {
  });
}
function stopListening() {
  if (!recognition) return;
  try {
    recognition.stop();
  } catch {
  }
  recognition = null;
}
function startListening() {
  stopListening();
  if (!SR) {
    report({ type: "STT_ERROR", error: "SpeechRecognition is unavailable in this Chrome build." });
    return;
  }
  const rec = new SR();
  rec.lang = navigator.language || "en-US";
  rec.continuous = false;
  rec.interimResults = true;
  rec.onresult = (e) => {
    let finalText = "";
    let interimText = "";
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const result = e.results[i];
      const text = result[0]?.transcript ?? "";
      if (result.isFinal) finalText += text;
      else interimText += text;
    }
    if (finalText.trim()) {
      report({ type: "STT_RESULT", transcript: finalText.trim().slice(0, 500), isFinal: true });
    } else if (interimText.trim()) {
      report({ type: "STT_RESULT", transcript: interimText.trim().slice(0, 500), isFinal: false });
    }
  };
  rec.onerror = (e) => {
    report({ type: "STT_ERROR", error: "Voice input error: " + String(e.error || "unknown").slice(0, 120) });
    recognition = null;
  };
  rec.onend = () => {
    recognition = null;
  };
  try {
    rec.start();
    recognition = rec;
  } catch (err) {
    recognition = null;
    report({ type: "STT_ERROR", error: "Could not start voice input: " + String(err.message || err).slice(0, 120) });
  }
}
chrome.runtime.onMessage.addListener((raw) => {
  const type = raw?.type;
  if (type === "STT_START") startListening();
  else if (type === "STT_STOP") stopListening();
  return false;
});
