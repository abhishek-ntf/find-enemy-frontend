// Test-only: lets Node import modules that `import './x.css'` (Vite handles this in the real build).
import { register } from 'node:module';
register('data:text/javascript,' + encodeURIComponent(`
export async function resolve(spec, ctx, next) { if (spec.endsWith('.css')) return { url: 'data:text/javascript,export default {}', shortCircuit: true }; return next(spec, ctx); }
`), import.meta.url);
