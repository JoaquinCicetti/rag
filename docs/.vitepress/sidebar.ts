import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { DefaultTheme } from "vitepress";

const DOCS_DIR = join(import.meta.dirname, "..");
const GUIDE_PAGES = ["ROADMAP", "SETUP", "ARCHITECTURE", "experiments"];
const STEPS_DIR = "steps";

const titleOf = (page: string): string => {
  const markdown = readFileSync(join(DOCS_DIR, `${page}.md`), "utf8");
  const heading = markdown.match(/^#\s+(.+)$/m)?.[1];
  return heading ?? page;
};

const stepPages = (): Array<string> => {
  const files = readdirSync(join(DOCS_DIR, STEPS_DIR));
  const pages = files.filter((file) => file.endsWith(".md")).sort();
  return pages.map((file) => `${STEPS_DIR}/${file.slice(0, -".md".length)}`);
};

const itemFor = (page: string): DefaultTheme.SidebarItem => ({
  text: titleOf(page),
  link: `/${page}`,
});

export const sidebar: Array<DefaultTheme.SidebarItem> = [
  { text: "Guide", items: GUIDE_PAGES.map(itemFor) },
  { text: "Steps", items: stepPages().map(itemFor) },
];
