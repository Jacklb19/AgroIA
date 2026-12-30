/* Orígenes que usan las páginas: fuentes de Google y tableros de Power BI. Todo lo demás se bloquea.
   Next incrusta scripts en cada página, por eso 'unsafe-inline'. */
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data:",
  "frame-src https://app.powerbi.com",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
].join("; ");

const CABECERAS = [
  /* En desarrollo Next necesita eval y un WebSocket para recargar. */
  ...(process.env.NODE_ENV === "production" ? [{ key: "Content-Security-Policy", value: CSP }] : []),
  { key: "Strict-Transport-Security", value: "max-age=31536000" },
  { key: "X-Content-Type-Options",    value: "nosniff" },
  { key: "X-Frame-Options",           value: "SAMEORIGIN" },
  { key: "Referrer-Policy",           value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy",        value: "camera=(), geolocation=(), microphone=(self)" },   // dictado del asistente
];

/* La base embebida solo viaja cuando se publica con una copia (docs/alpa/vercel.md); si no, pesaría para nada. */
const PGLITE = "./node_modules/@electric-sql/pglite/dist/**";
const EMBEBIDA = process.env.DB_COPIA
  ? { outputFileTracingIncludes: { "/api/**": [process.env.DB_COPIA, PGLITE] } }
  : { outputFileTracingExcludes: { "/**": [PGLITE] } };

/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  /* web/Dockerfile usa la salida autónoma; Vercel y "next start" no la necesitan. */
  output: process.env.SALIDA_AUTONOMA ? "standalone" : undefined,
  serverExternalPackages: ["@electric-sql/pglite"],
  ...EMBEBIDA,
  async headers() {
    return [{ source: "/(.*)", headers: CABECERAS }];
  },
  async redirects() {
    return [
      { source: "/dashboards", destination: "/datos", permanent: true },
      { source: "/impacto",    destination: "/",      permanent: true },
    ];
  },
};
export default nextConfig;
