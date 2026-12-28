import fs from 'node:fs/promises';
import path from 'node:path';
import { CrawlerAgent } from './agents/crawler.js';

async function main() {
  const targetUrl = process.argv[2];
  if (!targetUrl) {
    console.error('Usage: npm run crawl -- <targetUrl> [maxDepth] [maxPages]');
    process.exit(1);
  }

  const maxDepth = process.argv[3] ? Number(process.argv[3]) : 2;
  const maxPages = process.argv[4] ? Number(process.argv[4]) : 15;

  const agent = new CrawlerAgent();
  const manifest = await agent.run(
    { targetUrl, maxDepth, maxPages },
    {
      onEvent: (event) => {
        if (event.type === 'crawl:visit') {
          console.log(`[visit depth=${event.depth}] ${event.url}`);
        } else if (event.type === 'crawl:error') {
          console.error(`[error] ${event.url}: ${event.message}`);
        }
      },
    }
  );

  const outDir = path.resolve('runs', manifest.runId);
  await fs.mkdir(outDir, { recursive: true });
  const outPath = path.join(outDir, '01-crawl-manifest.json');
  await fs.writeFile(outPath, JSON.stringify(manifest, null, 2), 'utf8');

  console.log(`\nCrawl completed in ${manifest.durationMs}ms`);
  console.log(`Routes: ${manifest.summary.totalRoutes}, Forms: ${manifest.summary.totalForms}, Paths: ${manifest.summary.totalInteractionPaths}`);
  console.log(`Manifest written to: ${outPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
