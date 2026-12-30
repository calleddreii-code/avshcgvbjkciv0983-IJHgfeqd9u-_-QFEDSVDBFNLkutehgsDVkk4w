import { useEffect, useRef } from "react";
import Editor, { type OnMount } from "@monaco-editor/react";
import type * as Monaco from "monaco-editor";
import {
  CRUST_THEME_ID,
  LUAU_LANGUAGE_ID,
  initMonacoLuau,
  validateLuauSyntax,
} from "../lib/luauLanguage";

try {
  initMonacoLuau();
} catch (err) {
  console.error("Failed to initialize Monaco Luau language support:", err);
}

interface LuauEditorProps {
  value: string;
  onChange?: (next: string) => void;
  readOnly?: boolean;
  wordWrap?: "on" | "off";
  validate?: boolean;
  onSyntaxCountChange?: (errorCount: number) => void;
  ariaLabel: string;
  path: string;
}

export function LuauEditor({
  value,
  onChange,
  readOnly = false,
  wordWrap = "off",
  validate = false,
  onSyntaxCountChange,
  ariaLabel,
  path,
}: LuauEditorProps) {
  const monacoRef = useRef<typeof Monaco | null>(null);
  const editorRef = useRef<Monaco.editor.IStandaloneCodeEditor | null>(null);

  const runValidation = (src: string) => {
    if (!validate || !monacoRef.current || !editorRef.current) return;
    const model = editorRef.current.getModel();
    if (!model) return;
    const markers = validateLuauSyntax(src);
    monacoRef.current.editor.setModelMarkers(model, "luau-syntax", markers);
    onSyntaxCountChange?.(markers.length);
  };

  const handleMount: OnMount = (editor, monacoInstance) => {
    editorRef.current = editor;
    monacoRef.current = monacoInstance;
    if (validate) runValidation(value);
  };

  useEffect(() => {
    if (!validate || !monacoRef.current || !editorRef.current) return;
    const timer = window.setTimeout(() => runValidation(value), 220);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, validate]);

  return (
    <div className="relative min-h-0 w-full flex-1 overflow-hidden bg-[#0a0a0a]">
      <Editor
        height="100%"
        width="100%"
        path={path}
        language={LUAU_LANGUAGE_ID}
        theme={CRUST_THEME_ID}
        value={value}
        onChange={(next) => onChange?.(next ?? "")}
        onMount={handleMount}
        loading={
          <div className="flex h-full min-h-[300px] items-center justify-center bg-[#0a0a0a] font-mono text-xs text-neutral-500">
            Loading editor...
          </div>
        }
        options={{
          readOnly,
          domReadOnly: readOnly,
          ariaLabel,
          automaticLayout: true,
          fontFamily: "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace",
          fontSize: 13,
          lineHeight: 22,
          fontLigatures: true,
          minimap: { enabled: false },
          scrollBeyondLastLine: false,
          smoothScrolling: true,
          padding: { top: 14, bottom: 14 },
          wordWrap,
          wrappingStrategy: "simple",
          maxTokenizationLineLength: readOnly ? 20000 : 100000,
          renderLineHighlight: readOnly ? "none" : "line",
          bracketPairColorization: { enabled: !readOnly },
          guides: { bracketPairs: false, indentation: !readOnly },
          tabSize: 2,
          insertSpaces: true,
          overviewRulerBorder: false,
          hideCursorInOverviewRuler: readOnly,
          quickSuggestions: !readOnly,
          suggestOnTriggerCharacters: !readOnly,
          folding: !readOnly,
          lineNumbersMinChars: 3,
          glyphMargin: false,
          scrollbar: {
            verticalScrollbarSize: 8,
            horizontalScrollbarSize: 8,
          },
        }}
      />
    </div>
  );
}
