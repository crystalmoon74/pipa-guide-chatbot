import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

// 배포 빌드에만 넣는 CSP (개발 서버는 HMR 인라인 스크립트가 있어 제외).
// connect-src: 임베딩 모델(huggingface.co → CDN 리디렉트)과 사용자가 설정한 LLM 엔진(로컬 Ollama 또는 https API)
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdn.jsdelivr.net",
  "font-src https://fonts.gstatic.com https://cdn.jsdelivr.net",
  "img-src 'self' data:",
  "connect-src 'self' https: http://localhost:* http://127.0.0.1:*",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
].join("; ");

const cspPlugin = (): Plugin => ({
  name: "inject-csp",
  apply: "build",
  transformIndexHtml: (html) =>
    html.replace("<head>", `<head>
    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`),
});

// GitHub Pages 배포 주소: https://계정.github.io/pipa-guide-chatbot/
// 로컬 개발(npm run dev)에서는 "/" 를 쓴다.
export default defineConfig(({ command, isPreview }) => ({
  base: command === "build" || isPreview ? "/pipa-guide-chatbot/" : "/",
  plugins: [react(), cspPlugin()],
  build: { target: "es2022", chunkSizeWarningLimit: 1500 },
  optimizeDeps: { exclude: ["onnxruntime-web"] },
}));
