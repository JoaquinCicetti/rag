import { defineConfig } from "vitepress";
import { sidebar } from "./sidebar.ts";

const APP_URL = "https://rag.joaquincicetti.com.ar/";

export default defineConfig({
  lang: "en",
  title: "rag",
  description: "A RAG system built by hand, one step at a time",
  base: "/docs/",
  head: [["link", { rel: "icon", type: "image/svg+xml", href: "/docs/favicon.svg" }]],
  themeConfig: {
    nav: [{ text: "App", link: APP_URL, target: "_self" }],
    sidebar,
    outline: { level: [2, 3] },
    search: { provider: "local" },
    socialLinks: [{ icon: "github", link: "https://github.com/JoaquinCicetti/rag" }],
  },
  vite: {
    server: { fs: { allow: [".."] } },
  },
});
