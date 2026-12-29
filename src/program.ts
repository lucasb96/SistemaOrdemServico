/** Conversa com a janela do programa instalado (build/programa/Bancada.cs). No navegador, `program` é null. */
interface WebView { postMessage: (message: string) => void; addEventListener: (type: 'message', listener: (e: MessageEvent) => void) => void; removeEventListener: (type: 'message', listener: (e: MessageEvent) => void) => void }
const webview = (globalThis as { chrome?: { webview?: WebView } }).chrome?.webview;

export const program = webview ? {
  send: (command: 'minimizar' | 'tela-cheia' | 'fechar' | 'escolher-pasta') => webview.postMessage(command),
  onFolder(listener: (path: string) => void) {
    const receive = (e: MessageEvent) => { if (typeof e.data === 'string' && e.data.startsWith('pasta:')) listener(e.data.slice('pasta:'.length)); };
    webview.addEventListener('message', receive);
    return () => webview.removeEventListener('message', receive);
  },
} : null;
