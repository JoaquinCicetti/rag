import type { Theme } from "vitepress";
import DefaultTheme from "vitepress/theme";
import ChunkingPlayground from "../components/ChunkingPlayground.vue";
import HybridPlayground from "../components/HybridPlayground.vue";
import RankingPlayground from "../components/RankingPlayground.vue";
import Layout from "./Layout.vue";
import "./playground.css";

const theme: Theme = {
  extends: DefaultTheme,
  Layout,
  enhanceApp(context) {
    context.app.component("ChunkingPlayground", ChunkingPlayground);
    context.app.component("HybridPlayground", HybridPlayground);
    context.app.component("RankingPlayground", RankingPlayground);
  },
};

export default theme;
