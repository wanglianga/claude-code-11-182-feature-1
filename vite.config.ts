import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { handleMapApi } from './server-map.mjs';

// 开发模式下让 Vite dev server 同源提供换车地图 API（生产由 server.mjs 挂载同一处理函数）。
function mapApiPlugin(): Plugin {
  return {
    name: 'station-map-api',
    // connect 中间件；本工程未引入 @types/connect，参数用 any 显式标注以满足 noImplicitAny。
    configureServer(server) {
      server.middlewares.use((req: any, res: any, next: (err?: unknown) => void) => {
        try {
          const host = (req.headers.host as string) || 'localhost';
          const url = new URL(req.url || '/', `http://${host}`);
          if (!url.pathname.startsWith('/api/')) {
            next();
            return;
          }
          const handled = handleMapApi(req, res, url);
          if (!handled) next();
        } catch (err) {
          next(err);
        }
      });
    },
  };
}

// 生产构建为纯静态资源，由 server.mjs / 容器镜像托管。
// 不引入额外运行时依赖，保证 3 Mbps + 120ms RTT 冷开下首办 < 1.2s。
export default defineConfig({
  plugins: [react(), mapApiPlugin()],
  base: './',
  build: {
    target: 'es2020',
    cssCodeSplit: false,
    sourcemap: false,
    reportCompressedSize: false,
    chunkSizeWarningLimit: 900,
  },
  server: {
    host: '0.0.0.0',
    port: 5173,
  },
  preview: {
    host: '0.0.0.0',
    port: 4173,
  },
});
