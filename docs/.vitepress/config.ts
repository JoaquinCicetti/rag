import { defineConfig } from "vitepress";
import { sidebar } from "./sidebar.ts";

export default defineConfig({
  lang: "en",
  title: "rag",
  description: "A RAG system built by hand, one step at a time",
  cleanUrls: true,
  themeConfig: {
    sidebar,
    outline: { level: [2, 3] },
    search: { provider: "local" },
    socialLinks: [{ icon: "github", link: "https://github.com/JoaquinCicetti/rag" }],
  },
  vite: {
    server: { fs: { allow: [".."] } },
  },
});
