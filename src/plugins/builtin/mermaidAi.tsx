/**
 * Built-in plugin: Mermaid AI.
 *
 * - Renders ```mermaid fenced code blocks in notes as diagrams.
 * - Flowcharts are edited in the single built-in Flowchart tile / editor; this
 *   plugin no longer registers a separate diagram tile. Older "Mermaid diagram"
 *   tiles are migrated to Flowchart tiles when the workspace loads.
 */
import type { PluginDefinition } from '../api';
import { MermaidDiagram } from './MermaidDiagram';
import { extractMermaid } from '../../lib/flowchart';

export { extractMermaid };

/** The plugin definition. */
export const mermaidAiPlugin: PluginDefinition = {
  id: 'mermaid-ai',
  name: 'Mermaid diagrams',
  version: '2.0.0',
  author: 'Synapse',
  description: 'Render Mermaid diagrams in notes. Flowcharts are drawn in the built-in Flowchart tile, which also generates them with AI.',
  source: 'builtin',
  defaultEnabled: true,
  settings: [
    {
      key: 'renderInNotes',
      label: 'Render ```mermaid blocks in notes',
      description: 'Turn fenced mermaid code blocks into live diagrams in the read view.',
      type: 'toggle',
      default: true,
    },
  ],
  activate(ctx) {
    if (ctx.getConfig('renderInNotes', true)) {
      ctx.registerCodeBlock({
        language: 'mermaid',
        render: ({ code }) => <MermaidDiagram code={code} />,
      });
    }
  },
};

export { MermaidDiagram };
