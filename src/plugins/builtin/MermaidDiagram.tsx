import { useEffect, useId, useRef, useState } from 'react';
import { AlertTriangle, Loader2 } from 'lucide-react';

type MermaidModule = typeof import('mermaid');
let mermaidPromise: Promise<MermaidModule['default']> | null = null;

/** Load mermaid lazily (it is large) and configure it once. */
function loadMermaid(): Promise<MermaidModule['default']> {
  if (!mermaidPromise) {
    mermaidPromise = import('mermaid').then((m) => {
      const mermaid = m.default;
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: 'strict',
        theme: 'base',
        fontFamily: "'Inter', 'Segoe UI', system-ui, sans-serif",
        themeVariables: {
          primaryColor: '#ececfd',
          primaryTextColor: '#1c2033',
          primaryBorderColor: '#5b5bd6',
          lineColor: '#7c839a',
          secondaryColor: '#e2f6f3',
          tertiaryColor: '#f4f5f9',
          fontSize: '13px',
        },
        flowchart: { curve: 'basis' },
        sequence: { useMaxWidth: true },
      });
      return mermaid;
    });
  }
  return mermaidPromise;
}

interface Props {
  code: string;
  /** Extra class on the wrapper. */
  className?: string;
}

/** Render a Mermaid diagram to inline SVG. Shows a readable error if the source is invalid. */
export function MermaidDiagram({ code, className }: Props) {
  const reactId = useId();
  const [svg, setSvg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const seq = useRef(0);

  useEffect(() => {
    let cancelled = false;
    const source = code.trim();
    if (!source) {
      setSvg(null);
      setError(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    const run = async () => {
      try {
        const mermaid = await loadMermaid();
        const id = `mmd-${reactId.replace(/[^a-zA-Z0-9]/g, '')}-${++seq.current}`;
        const { svg: out } = await mermaid.render(id, source);
        if (!cancelled) {
          setSvg(out);
          setError(null);
        }
      } catch (e) {
        if (!cancelled) {
          setSvg(null);
          setError(e instanceof Error ? e.message : String(e));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [code, reactId]);

  if (loading && !svg) {
    return (
      <div className={`mmd mmd-loading${className ? ` ${className}` : ''}`}>
        <Loader2 size={14} className="mmd-spin" /> Rendering diagram…
      </div>
    );
  }
  if (error) {
    return (
      <div className={`mmd mmd-error${className ? ` ${className}` : ''}`} role="alert">
        <div className="mmd-error-head">
          <AlertTriangle size={14} /> Diagram error
        </div>
        <div className="mmd-error-msg">{error.split('\n')[0]}</div>
        <pre className="mmd-error-src">{code}</pre>
      </div>
    );
  }
  if (!svg) return null;
  return <div className={`mmd${className ? ` ${className}` : ''}`} dangerouslySetInnerHTML={{ __html: svg }} />;
}
