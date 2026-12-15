// Register editor extensions here. No Lua runtime or renderer changes are needed.
import { longMapPlugin } from './longmap';
import { LongMapPanel } from '../LongMapPanel';
import { registerEditorView } from './views';
registerEditorView(longMapPlugin.id,LongMapPanel);
