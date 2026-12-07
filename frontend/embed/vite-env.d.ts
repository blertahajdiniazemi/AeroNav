/// <reference types="vite/client" />

declare module '*.pbf?inline' {
  const src: string;
  export default src;
}
