/** Built-in plugins that ship with Synapse. Add new ones to this list. */
import type { PluginDefinition } from '../api';
import { mermaidAiPlugin } from './mermaidAi';
import { googleCalendarPlugin } from './googleCalendar';

export const BUILTIN_PLUGINS: PluginDefinition[] = [mermaidAiPlugin, googleCalendarPlugin];
