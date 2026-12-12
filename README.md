# Study Board

A private academic system for one UCL student (BSc Social Sciences with Data Science, 2026/27), covering
SOCS0030, MATH0045, POLS0007 and SOCS0024. Built on the open structure of `8aaroo/study-board`, with a database,
automatic Moodle sync and change detection, a lecture library, lecture notes written by Claude via the connector, topic mastery tracking,
practice with feedback, a daily planner, a daily email and a Claude (MCP) connector.

- **Setup:** [docs/SETUP.md](docs/SETUP.md)
- **How it works:** [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- **Status:** [docs/IMPLEMENTATION_PROGRESS.md](docs/IMPLEMENTATION_PROGRESS.md)
- **Audit of the original:** [docs/PROJECT_AUDIT.md](docs/PROJECT_AUDIT.md)
- **Note format:** [notes/README.md](notes/README.md)
- **Configuration:** [.env.example](.env.example)

Everything runs on free tiers. Secrets are set only in Vercel / GitHub secrets. Never commit them.

```bash
npm install
npm run dev     # live/sample mode without a database
npm test
```
