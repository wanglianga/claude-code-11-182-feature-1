// server-map.mjs 的最小类型声明（避免 vite.config.ts 引入时缺类型；
// 请求/响应对象沿用 Node http 的 IncomingMessage/ServerResponse 形状，这里用宽松类型）。
export function handleMapApi(req: unknown, res: unknown, url: URL): boolean;
