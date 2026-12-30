import { loader } from "@monaco-editor/react";
import * as monaco from "monaco-editor";
import editorWorker from "monaco-editor/editor/editor.worker.js?worker";
import { CFF } from "../obfuscator/cff.js";
import { isAlnum, isAlpha, isDigit, isHex, matchLongOpenAt } from "../obfuscator/utils.js";

export const LUAU_LANGUAGE_ID = "luau";
export const CRUST_THEME_ID = "crustfuscate-dark";

let initialized = false;

const LUAU_KEYWORDS = [
  "and",
  "break",
  "do",
  "else",
  "elseif",
  "end",
  "false",
  "for",
  "function",
  "goto",
  "if",
  "in",
  "local",
  "nil",
  "not",
  "or",
  "repeat",
  "return",
  "then",
  "true",
  "until",
  "while",
  "continue",
  "type",
  "export",
  "declare",
];

const LUAU_TYPE_KEYWORDS = [
  "any",
  "boolean",
  "buffer",
  "never",
  "number",
  "string",
  "thread",
  "unknown",
  "userdata",
  "vector",
  "typeof",
];

const LUAU_BUILTINS = [
  "assert",
  "collectgarbage",
  "dofile",
  "error",
  "getfenv",
  "getmetatable",
  "ipairs",
  "load",
  "loadfile",
  "loadstring",
  "newproxy",
  "next",
  "pairs",
  "pcall",
  "print",
  "rawequal",
  "rawget",
  "rawlen",
  "rawset",
  "require",
  "select",
  "setfenv",
  "setmetatable",
  "tonumber",
  "tostring",
  "type",
  "unpack",
  "warn",
  "xpcall",
  "_G",
  "_ENV",
  "_VERSION",
  "bit32",
  "coroutine",
  "debug",
  "io",
  "math",
  "os",
  "package",
  "table",
  "utf8",
  "task",
  "game",
  "workspace",
  "script",
  "Instance",
  "Vector2",
  "Vector3",
  "CFrame",
  "Color3",
  "Enum",
  "UDim",
  "UDim2",
  "Rect",
  "Ray",
  "Region3",
  "BrickColor",
  "TweenInfo",
  "Random",
  "NumberRange",
  "NumberSequence",
  "ColorSequence",
  "tick",
  "time",
  "wait",
  "spawn",
  "delay",
];

const STDLIB_MEMBERS: Record<string, string[]> = {
  string: [
    "byte", "char", "dump", "find", "format", "gmatch", "gsub", "len",
    "lower", "match", "pack", "packsize", "rep", "reverse", "split", "sub",
    "unpack", "upper",
  ],
  table: [
    "clear", "clone", "concat", "create", "find", "foreach", "foreachi",
    "freeze", "getn", "insert", "isfrozen", "maxn", "move", "pack",
    "remove", "sort", "unpack",
  ],
  math: [
    "abs", "acos", "asin", "atan", "atan2", "ceil", "clamp", "cos", "cosh",
    "deg", "exp", "floor", "fmod", "frexp", "huge", "ldexp", "lerp", "log",
    "log10", "map", "max", "min", "modf", "noise", "pi", "pow", "rad",
    "random", "randomseed", "round", "sign", "sin", "sinh", "sqrt", "tan",
    "tanh",
  ],
  bit32: [
    "arshift", "band", "bnot", "bor", "btest", "bxor", "byteswap",
    "countlz", "countrz", "extract", "lrotate", "lshift", "replace",
    "rrotate", "rshift",
  ],
  buffer: [
    "copy", "create", "fill", "fromstring", "len", "readbits", "readf32",
    "readf64", "readi16", "readi32", "readi8", "readstring", "readu16",
    "readu32", "readu8", "tostring", "writebits", "writef32", "writef64",
    "writei16", "writei32", "writei8", "writestring", "writeu16", "writeu32",
    "writeu8",
  ],
  coroutine: ["close", "create", "isyieldable", "resume", "running", "status", "wrap", "yield"],
  debug: ["gethook", "getinfo", "getlocal", "getmetatable", "info", "profilebegin", "profileend", "sethook", "traceback"],
  os: ["clock", "date", "difftime", "execute", "exit", "getenv", "remove", "rename", "setlocale", "time", "tmpname"],
  utf8: ["char", "charpattern", "codepoint", "codes", "graphemes", "len", "nfcnormalize", "nfdnormalize", "offset"],
  task: ["cancel", "defer", "delay", "desynchronize", "spawn", "synchronize", "wait"],
};

const LUAU_SNIPPETS: Array<{ label: string; detail: string; insertText: string }> = [
  {
    label: "local function",
    detail: "Declare a local function",
    insertText: "local function ${1:name}(${2})\n\t${0}\nend",
  },
  {
    label: "fornum",
    detail: "Numeric for loop",
    insertText: "for ${1:i} = ${2:1}, ${3:n} do\n\t${0}\nend",
  },
  {
    label: "foripairs",
    detail: "ipairs iterator loop",
    insertText: "for ${1:i}, ${2:v} in ipairs(${3:list}) do\n\t${0}\nend",
  },
  {
    label: "forpairs",
    detail: "pairs iterator loop",
    insertText: "for ${1:k}, ${2:v} in pairs(${3:tbl}) do\n\t${0}\nend",
  },
  {
    label: "if then end",
    detail: "Conditional block",
    insertText: "if ${1:cond} then\n\t${0}\nend",
  },
  {
    label: "type alias",
    detail: "Luau type alias",
    insertText: "type ${1:Name} = {\n\t${2:field}: ${3:number},\n}",
  },
  {
    label: "export type",
    detail: "Exported Luau type alias",
    insertText: "export type ${1:Name} = ${2:any}",
  },
];

export function initMonacoLuau(): typeof monaco {
  if (initialized) return monaco;
  initialized = true;

  // Serve Monaco worker from bundled Vite asset — zero external CDN dependency
  (self as unknown as { MonacoEnvironment?: monaco.Environment }).MonacoEnvironment = {
    getWorker() {
      return new editorWorker();
    },
  };

  loader.config({ monaco });

  monaco.languages.register({
    id: LUAU_LANGUAGE_ID,
    extensions: [".lua", ".luau", ".wlua"],
    aliases: ["Luau", "luau", "Lua", "lua"],
    mimetypes: ["text/x-luau", "text/x-lua"],
  });

  monaco.languages.setLanguageConfiguration(LUAU_LANGUAGE_ID, {
    comments: {
      lineComment: "--",
      blockComment: ["--[[", "]]"],
    },
    brackets: [
      ["{", "}"],
      ["[", "]"],
      ["(", ")"],
    ],
    autoClosingPairs: [
      { open: "{", close: "}" },
      { open: "[", close: "]" },
      { open: "(", close: ")" },
      { open: '"', close: '"', notIn: ["string"] },
      { open: "'", close: "'", notIn: ["string"] },
      { open: "`", close: "`", notIn: ["string"] },
    ],
    surroundingPairs: [
      { open: "{", close: "}" },
      { open: "[", close: "]" },
      { open: "(", close: ")" },
      { open: '"', close: '"' },
      { open: "'", close: "'" },
      { open: "`", close: "`" },
    ],
    folding: {
      markers: {
        start: new RegExp("^\\s*--\\s*#?region\\b"),
        end: new RegExp("^\\s*--\\s*#?endregion\\b"),
      },
    },
    indentationRules: {
      increaseIndentPattern:
        /^(?!.*--)(.*(\b(then|do|repeat|else|elseif)\b|\bfunction\b[^(]*\(.*\)\s*$|\{\s*$|=\s*\{\s*$))/,
      decreaseIndentPattern: /^\s*(elseif|else|end|until|\})\b/,
    },
  });

  monaco.languages.setMonarchTokensProvider(LUAU_LANGUAGE_ID, {
    defaultToken: "",
    tokenPostfix: ".luau",
    keywords: LUAU_KEYWORDS,
    typeKeywords: LUAU_TYPE_KEYWORDS,
    builtins: LUAU_BUILTINS,
    operators: [
      "+", "-", "*", "/", "//", "%", "^", "#",
      "==", "~=", "<=", ">=", "<", ">", "=",
      "(", ")", "{", "}", "[", "]", "::", ";",
      ":", ",", ".", "..", "...",
      "+=", "-=", "*=", "/=", "//=", "%=", "^=", "..=",
      "->", "|", "&", "?",
    ],
    symbols: /[=><!~?:&|+\-*/^%#.]+/,
    escapes: /\\(?:[abfnrtvz\\"'\n`]|x[0-9A-Fa-f]{2}|u\{[0-9A-Fa-f]+\}|\d{1,3})/,

    tokenizer: {
      root: [
        // Function declarations: highlight function name distinctly
        [
          /(function)(\s+)([a-zA-Z_][\w.]*(?::[a-zA-Z_]\w*)?)/,
          ["keyword", "white", "entity.name.function"],
        ],
        // Local function / identifier rules
        [
          /[a-zA-Z_]\w*/,
          {
            cases: {
              "@keywords": "keyword",
              "@typeKeywords": "type.identifier",
              "@builtins": "predefined",
              "@default": "identifier",
            },
          },
        ],

        // Whitespace & comments
        { include: "@whitespace" },

        // Method call `:method(`
        [/:([a-zA-Z_]\w*)(?=\s*\()/, ["delimiter", "entity.name.function"]],

        // Long strings: [=[ ... ]=] (must come BEFORE @brackets so [=[ is not split)
        [/\[(=*)\[/, { token: "string.delim", next: "@longString.$1" }],

        // Delimiters and operators
        [/[{}()[\]]/, "@brackets"],
        [/[<>](?!@symbols)/, "@brackets"],
        [
          /@symbols/,
          {
            cases: {
              "@operators": "operator",
              "@default": "",
            },
          },
        ],

        // Numbers: hex, binary, float, scientific, numeric underscores
        [/0[xX][0-9a-fA-F_]+(?:\.[0-9a-fA-F_]*)?(?:[pP][+-]?[0-9_]+)?/, "number.hex"],
        [/0[bB][01_]+/, "number.binary"],
        [/\d[\d_]*\.(?!\.)[\d_]*(?:[eE][+-]?[\d_]+)?/, "number.float"],
        [/\.\d[\d_]*(?:[eE][+-]?[\d_]+)?/, "number.float"],
        [/\d[\d_]*(?:[eE][+-]?[\d_]+)?/, "number"],

        // Delimiter
        [/[;,.]/, "delimiter"],

        // Double / single quoted strings
        [/"([^"\\]|\\.)*$/, "string.invalid"],
        [/'([^'\\]|\\.)*$/, "string.invalid"],
        [/"/, "string", "@stringDouble"],
        [/'/, "string", "@stringSingle"],

        // Luau interpolated backtick string
        [/`/, "string.interp", "@stringInterp"],
      ],

      whitespace: [
        [/[ \t\r\n]+/, "white"],
        [/--\[(=*)\[/, { token: "comment", next: "@longComment.$1" }],
        [/--.*$/, "comment"],
      ],

      longComment: [
        [
          /\](=*)\]/,
          {
            cases: {
              "$1==$S2": { token: "comment", next: "@pop" },
              "@default": "comment",
            },
          },
        ],
        [/[^\]]+/, "comment"],
        [/./, "comment"],
      ],

      longString: [
        [
          /\](=*)\]/,
          {
            cases: {
              "$1==$S2": { token: "string.delim", next: "@pop" },
              "@default": "string",
            },
          },
        ],
        [/[^\]]+/, "string"],
        [/./, "string"],
      ],

      stringDouble: [
        [/[^\\"]+/, "string"],
        [/@escapes/, "string.escape"],
        [/\\./, "string.escape.invalid"],
        [/"/, "string", "@pop"],
      ],

      stringSingle: [
        [/[^\\']+/, "string"],
        [/@escapes/, "string.escape"],
        [/\\./, "string.escape.invalid"],
        [/'/, "string", "@pop"],
      ],

      stringInterp: [
        [/\{/, { token: "delimiter.curly", next: "@interpExpr" }],
        [/[^\\`{]+/, "string.interp"],
        [/@escapes/, "string.escape"],
        [/\\./, "string.escape.invalid"],
        [/`/, "string.interp", "@pop"],
      ],

      interpExpr: [
        [/\}/, { token: "delimiter.curly", next: "@pop" }],
        { include: "@root" },
      ],
    },
  });

  monaco.editor.defineTheme(CRUST_THEME_ID, {
    base: "vs-dark",
    inherit: true,
    rules: [
      { token: "comment", foreground: "737373", fontStyle: "italic" },
      { token: "keyword", foreground: "ffffff", fontStyle: "bold" },
      { token: "type.identifier", foreground: "d4d4d4", fontStyle: "italic" },
      { token: "predefined", foreground: "e5e5e5", fontStyle: "underline" },
      { token: "entity.name.function", foreground: "ffffff", fontStyle: "bold" },
      { token: "identifier", foreground: "d4d4d4" },
      { token: "string", foreground: "b3b3b3" },
      { token: "string.delim", foreground: "e5e5e5", fontStyle: "bold" },
      { token: "string.interp", foreground: "c7c7c7" },
      { token: "string.escape", foreground: "ffffff", fontStyle: "bold" },
      { token: "string.invalid", foreground: "f5f5f5", fontStyle: "underline" },
      { token: "number", foreground: "e5e5e5" },
      { token: "number.hex", foreground: "e5e5e5" },
      { token: "number.binary", foreground: "e5e5e5" },
      { token: "number.float", foreground: "e5e5e5" },
      { token: "operator", foreground: "a3a3a3" },
      { token: "delimiter", foreground: "8a8a8a" },
      { token: "delimiter.curly", foreground: "ffffff", fontStyle: "bold" },
    ],
    colors: {
      "editor.background": "#0a0a0a",
      "editor.foreground": "#e5e5e5",
      "editorLineNumber.foreground": "#525252",
      "editorLineNumber.activeForeground": "#fafafa",
      "editor.lineHighlightBackground": "#171717",
      "editor.selectionBackground": "#40404088",
      "editor.inactiveSelectionBackground": "#26262688",
      "editorCursor.foreground": "#ffffff",
      "editorIndentGuide.background1": "#262626",
      "editorIndentGuide.activeBackground1": "#404040",
      "editorWidget.background": "#121212",
      "editorWidget.border": "#262626",
      "editorSuggestWidget.background": "#121212",
      "editorSuggestWidget.border": "#262626",
      "editorSuggestWidget.selectedBackground": "#262626",
      "editorHoverWidget.background": "#121212",
      "editorHoverWidget.border": "#262626",
      "editorBracketMatch.background": "#ffffff20",
      "editorBracketMatch.border": "#ffffff80",
      "scrollbarSlider.background": "#40404066",
      "scrollbarSlider.hoverBackground": "#52525299",
      "scrollbarSlider.activeBackground": "#737373bb",
    },
  });

  monaco.languages.registerCompletionItemProvider(LUAU_LANGUAGE_ID, {
    triggerCharacters: ["."],
    provideCompletionItems(model, position) {
      const word = model.getWordUntilPosition(position);
      const range: monaco.IRange = {
        startLineNumber: position.lineNumber,
        endLineNumber: position.lineNumber,
        startColumn: word.startColumn,
        endColumn: word.endColumn,
      };
      const linePrefix = model.getValueInRange({
        startLineNumber: position.lineNumber,
        startColumn: 1,
        endLineNumber: position.lineNumber,
        endColumn: position.column,
      });

      const dotMatch = linePrefix.match(/([a-zA-Z_]\w*)\.[\w]*$/);
      if (dotMatch) {
        const members = STDLIB_MEMBERS[dotMatch[1]];
        if (members) {
          return {
            suggestions: members.map((m) => ({
              label: m,
              kind: monaco.languages.CompletionItemKind.Method,
              insertText: m,
              detail: `${dotMatch[1]}.${m}`,
              range,
            })),
          };
        }
        return { suggestions: [] };
      }

      const suggestions: monaco.languages.CompletionItem[] = [
        ...LUAU_KEYWORDS.map((kw) => ({
          label: kw,
          kind: monaco.languages.CompletionItemKind.Keyword,
          insertText: kw,
          range,
        })),
        ...LUAU_TYPE_KEYWORDS.map((tk) => ({
          label: tk,
          kind: monaco.languages.CompletionItemKind.TypeParameter,
          insertText: tk,
          detail: "Luau type",
          range,
        })),
        ...LUAU_BUILTINS.map((fn) => ({
          label: fn,
          kind: monaco.languages.CompletionItemKind.Function,
          insertText: fn,
          detail: "Lua / Luau global",
          range,
        })),
        ...LUAU_SNIPPETS.map((sn) => ({
          label: sn.label,
          kind: monaco.languages.CompletionItemKind.Snippet,
          insertText: sn.insertText,
          insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
          detail: sn.detail,
          range,
        })),
      ];
      return { suggestions };
    },
  });

  return monaco;
}

interface PosToken {
  kind: string;
  text: string;
  line: number;
  col: number;
  endLine: number;
  endCol: number;
}

// Line/column-aware Luau tokenizer used solely for Monaco live syntax diagnostics
function tokenizeWithPositions(src: string): {
  tokens: PosToken[];
  errors: monaco.editor.IMarkerData[];
} {
  const tokens: PosToken[] = [];
  const errors: monaco.editor.IMarkerData[] = [];
  let i = 0;
  let line = 1;
  let col = 1;
  const n = src.length;

  const advance = (count: number) => {
    for (let k = 0; k < count && i < n; k++, i++) {
      if (src[i] === "\n") {
        line++;
        col = 1;
      } else {
        col++;
      }
    }
  };

  while (i < n) {
    const c = src[i];
    if (c === " " || c === "\t" || c === "\n" || c === "\r") {
      advance(1);
    } else if (c === "-" && src[i + 1] === "-") {
      if (src[i + 2] === "[") {
        const lo = matchLongOpenAt(src, i + 2);
        if (lo) {
          const close = "]" + lo.eq + "]";
          const end = src.indexOf(close, lo.contentStart);
          if (end < 0) {
            errors.push({
              severity: monaco.MarkerSeverity.Error,
              message: "Unclosed long comment",
              startLineNumber: line,
              startColumn: col,
              endLineNumber: line,
              endColumn: col + 4,
            });
            break;
          }
          advance(end + close.length - i);
          continue;
        }
      }
      const nl = src.indexOf("\n", i);
      advance(nl >= 0 ? nl - i : n - i);
    } else if (c === "'" || c === '"') {
      const startLine = line;
      const startCol = col;
      const q = c;
      const startIdx = i;
      advance(1);
      let closed = false;
      while (i < n) {
        if (src[i] === "\\") {
          advance(Math.min(2, n - i));
        } else if (src[i] === q) {
          advance(1);
          closed = true;
          break;
        } else if (src[i] === "\n") {
          break;
        } else {
          advance(1);
        }
      }
      if (!closed) {
        errors.push({
          severity: monaco.MarkerSeverity.Error,
          message: "Unterminated string literal",
          startLineNumber: startLine,
          startColumn: startCol,
          endLineNumber: line,
          endColumn: col + 1,
        });
      }
      tokens.push({
        kind: "string",
        text: src.slice(startIdx, i),
        line: startLine,
        col: startCol,
        endLine: line,
        endCol: col,
      });
    } else if (c === "`") {
      const startLine = line;
      const startCol = col;
      const startIdx = i;
      advance(1);
      let closed = false;
      while (i < n) {
        if (src[i] === "\\") advance(Math.min(2, n - i));
        else if (src[i] === "`") {
          advance(1);
          closed = true;
          break;
        } else advance(1);
      }
      if (!closed) {
        errors.push({
          severity: monaco.MarkerSeverity.Error,
          message: "Unterminated interpolated string",
          startLineNumber: startLine,
          startColumn: startCol,
          endLineNumber: line,
          endColumn: col + 1,
        });
      }
      tokens.push({
        kind: "interp",
        text: src.slice(startIdx, i),
        line: startLine,
        col: startCol,
        endLine: line,
        endCol: col,
      });
    } else if (c === "[" && matchLongOpenAt(src, i)) {
      const startLine = line;
      const startCol = col;
      const startIdx = i;
      const lo = matchLongOpenAt(src, i)!;
      const close = "]" + lo.eq + "]";
      const end = src.indexOf(close, lo.contentStart);
      if (end < 0) {
        errors.push({
          severity: monaco.MarkerSeverity.Error,
          message: "Unclosed long string literal",
          startLineNumber: startLine,
          startColumn: startCol,
          endLineNumber: line,
          endColumn: col + lo.contentStart - i,
        });
        advance(n - i);
      } else {
        advance(end + close.length - i);
      }
      tokens.push({
        kind: "string",
        text: src.slice(startIdx, i),
        line: startLine,
        col: startCol,
        endLine: line,
        endCol: col,
      });
    } else if (isAlpha(c)) {
      const startLine = line;
      const startCol = col;
      const startIdx = i;
      let j = i + 1;
      while (j < n && isAlnum(src[j])) j++;
      advance(j - i);
      tokens.push({
        kind: "name",
        text: src.slice(startIdx, i),
        line: startLine,
        col: startCol,
        endLine: line,
        endCol: col,
      });
    } else if (isDigit(c) || (c === "." && isDigit(src[i + 1]))) {
      const startLine = line;
      const startCol = col;
      const startIdx = i;
      let j = i;
      const two = src.slice(i, i + 2).toLowerCase();
      if (two === "0x") {
        j = i + 2;
        while (j < n && (isHex(src[j]) || src[j] === "_")) j++;
        if (src[j] === "." && src[j + 1] !== ".") {
          j++;
          while (j < n && (isHex(src[j]) || src[j] === "_")) j++;
        }
        if (src[j] && src[j].toLowerCase() === "p") {
          j++;
          if (src[j] === "+" || src[j] === "-") j++;
          while (j < n && (isDigit(src[j]) || src[j] === "_")) j++;
        }
      } else if (two === "0b") {
        j = i + 2;
        while (j < n && (src[j] === "0" || src[j] === "1" || src[j] === "_")) j++;
      } else {
        if (c === ".") j = i + 1;
        while (j < n && (isDigit(src[j]) || src[j] === "_")) j++;
        if (src[j] === "." && src[j + 1] !== ".") {
          j++;
          while (j < n && (isDigit(src[j]) || src[j] === "_")) j++;
        }
        if (src[j] && src[j].toLowerCase() === "e") {
          j++;
          if (src[j] === "+" || src[j] === "-") j++;
          while (j < n && (isDigit(src[j]) || src[j] === "_")) j++;
        }
      }
      advance(j - i);
      tokens.push({
        kind: "number",
        text: src.slice(startIdx, i),
        line: startLine,
        col: startCol,
        endLine: line,
        endCol: col,
      });
    } else {
      const startLine = line;
      const startCol = col;
      const three = src.slice(i, i + 3);
      const two = src.slice(i, i + 2);
      if (["...", "..=", "//=", "<<=", ">>="].includes(three)) {
        advance(3);
        tokens.push({ kind: "op", text: three, line: startLine, col: startCol, endLine: line, endCol: col });
      } else if (
        [
          "..", "==", "~=", "<=", ">=", "::", "//", "<<", ">>",
          "+=", "-=", "*=", "/=", "%=", "^=", "&&", "||", "->",
        ].includes(two)
      ) {
        advance(2);
        tokens.push({ kind: "op", text: two, line: startLine, col: startCol, endLine: line, endCol: col });
      } else {
        advance(1);
        tokens.push({ kind: "op", text: c, line: startLine, col: startCol, endLine: line, endCol: col });
      }
    }
  }

  return { tokens, errors };
}

export function validateLuauSyntax(source: string): monaco.editor.IMarkerData[] {
  const { tokens, errors } = tokenizeWithPositions(source);
  if (errors.length > 0) return errors;
  if (tokens.length === 0) return [];

  const parser = new CFF._internals.Parser(tokens);
  try {
    parser.parseChunk();
    if (parser.pos < tokens.length) {
      const extra = tokens[parser.pos];
      return [
        {
          severity: monaco.MarkerSeverity.Error,
          message: `Unexpected token '${extra.text}'`,
          startLineNumber: extra.line,
          startColumn: extra.col,
          endLineNumber: extra.endLine,
          endColumn: extra.endCol,
        },
      ];
    }
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    const message = rawMsg.replace(/^cff:\s*/, "");
    const tok = tokens[Math.min(parser.pos, tokens.length - 1)];
    return [
      {
        severity: monaco.MarkerSeverity.Error,
        message,
        startLineNumber: tok.line,
        startColumn: tok.col,
        endLineNumber: tok.endLine,
        endColumn: Math.max(tok.col + 1, tok.endCol),
      },
    ];
  }
  return [];
}
