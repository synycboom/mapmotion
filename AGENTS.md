# Notes for coding agents

## Test everything yourself

Test every change yourself before you report it. Don't hand testing back to
the owner when you can do it.

- Run the fast checks on what you changed: `npm test` (engine and web unit
  tests), `npm run test:agents` (the AI Director's network, actions and
  dialog) and `npm run build`.
- When a test needs a browser, such as layout, responsive checks, or the
  editor or AI Director on the live site, use your own browser (for example
  the cloud browser your session provides). Check phone, tablet and desktop
  widths for any UI change.
- Vercel preview deployments are sign-in protected, so test UI changes on the
  production site after merging: https://mapmotion-web.vercel.app/ and
  https://mapmotion-web.vercel.app/editor.
- Say what you tested and what you couldn't, in your report.

## Merging and deploying

The owner allows agents to merge and deploy MapMotion pull requests without
asking. Merging to `main` deploys to production through Vercel. Anything
else that reaches people or can't be undone still needs the owner's yes.

## The AI Director

The Director is an open agentic web agent network; see "AI Director" in
README.md. Keep `apps/web/public/editor/runtime/` an unchanged copy of the
reference runtime, and rebuild the network after editing its HOCON with
`apps/web/scripts/build-director.sh`.
