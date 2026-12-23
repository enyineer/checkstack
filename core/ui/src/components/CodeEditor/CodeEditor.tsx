// Public `CodeEditor` component. Adapts the stable `CodeEditorProps` API to the
// `@typefox/monaco-editor-react`-backed `TypefoxEditor` (real VS Code language
// services in the browser). Consumers (DynamicForm, automation, healthcheck)
// import this and are unaffected by the underlying editor implementation.
import { useEffect, useState, type ComponentType } from "react";
import { Maximize2 } from "lucide-react";
import type { TypefoxEditorProps } from "./TypefoxEditor";
import { popoutTitle } from "./popoutTitle";
import type { CodeEditorProps } from "./types";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "../Dialog";
import { Skeleton } from "../Skeleton";
import { IconButton } from "../IconButton";
import { cn } from "../../utils";

// Load the Monaco-backed editor chunk on demand WITHOUT React.lazy/Suspense.
//
// The `import("./TypefoxEditor")` is still dynamic, so the whole `@codingame/*`
// / Monaco stack stays in its own chunk and off pages that merely import
// primitives from the `@checkstack/ui` barrel (e.g. the login page) - the
// bundle-split goal is preserved. But we deliberately do NOT use `React.lazy` +
// `<Suspense>`: suspending THROUGH `@typefox`'s `MonacoEditorReactComp` makes
// React (under StrictMode's mount -> unmount -> remount) re-run the wrapper's
// ONE-SHOT global monaco-vscode init against already-initialized services,
// throwing "Services are already initialized" so the editor never reaches
// `onEditorStartDone` and never renders (dev-only; the prod Rollup build is
// fine). The wrapper expects a stable, non-suspending parent. So we resolve the
// chunk imperatively and render the wrapper only once it's loaded - a plain,
// synchronous mount, exactly as the pre-#236 static import behaved.
/** @perCopy the promise of the shared editor module. */
let editorModulePromise: Promise<typeof import("./TypefoxEditor")> | undefined;
const loadEditorModule = (): Promise<typeof import("./TypefoxEditor")> =>
  (editorModulePromise ??= import("./TypefoxEditor"));

const useTypefoxEditor = (): ComponentType<TypefoxEditorProps> | null => {
  const [Editor, setEditor] = useState<ComponentType<TypefoxEditorProps> | null>(
    null,
  );
  useEffect(() => {
    let active = true;
    void loadEditorModule().then((mod) => {
      if (active) setEditor(() => mod.TypefoxEditor);
    });
    return () => {
      active = false;
    };
  }, []);
  return Editor;
};

/**
 * The edge of a text field around the editor: Monaco draws none itself, so the
 * code stood on the page without a border. The ring follows focus in the code
 * only, the Expand button beside it has its own. No `overflow-hidden`: the
 * suggestion list hangs out of the editor. The 2px padding keeps Monaco's
 * square corners inside the rounded edge.
 */
const EDITOR_FRAME = cn(
  "rounded border border-input bg-card p-0.5 ring-offset-background",
  "has-[[data-editor-body]:focus-within]:ring-2 has-[[data-editor-body]:focus-within]:ring-ring has-[[data-editor-body]:focus-within]:ring-offset-2",
);

/**
 * Placeholder shown while the Monaco chunk loads. A plain `Skeleton` block
 * (which already honours `usePerformance` / `isLowPower`) sized to the editor's
 * height, so the layout doesn't jump and low-power devices avoid a heavy
 * spinner.
 */
const EditorLoadingFallback = ({ minHeightPx }: { minHeightPx: number }) => (
  <Skeleton
    className="w-full rounded-md"
    style={{ height: `${minHeightPx}px` }}
  />
);

/**
 * Code editor with context-aware IntelliSense, template / shell completion, and
 * structural validation. See `CodeEditorProps`.
 *
 * Renders the inline editor with an "expand" button in the top right corner that
 * opens the SAME editor (same `value` / `onChange` / completion props) in a
 * large full-screen overlay for comfortably editing big scripts. Both the
 * inline and overlay editors are `TypefoxEditor` instances bound to the same
 * controlled `value`, so edits stay in sync and closing the overlay keeps them.
 */
export const CodeEditor = ({
  id,
  value,
  onValueChange,
  language = "typescript",
  minHeight = "100px",
  readOnly,
  placeholder,
  typeDefinitions,
  templateProperties,
  shellEnvVars,
  markers,
  acquireTypes,
  acquireResetKey,
  sdkTypes,
  sdkTypesResetKey,
  importablePackages,
  allowPopout = true,
  title,
  deferInit,
}: CodeEditorProps) => {
  const [popoutOpen, setPopoutOpen] = useState(false);
  // Resolved Monaco editor component (null until its chunk loads). Loaded
  // imperatively rather than via React.lazy/Suspense - see loadEditorModule.
  const TypefoxEditor = useTypefoxEditor();

  // CodeEditorProps.minHeight is a CSS length string ("240px"); TypefoxEditor
  // takes a pixel number.
  const minHeightPx = Number.parseInt(minHeight, 10) || 100;
  const editorId = id ?? "code-editor";

  // Shared editor props for both the inline and overlay instances. The overlay
  // instance overrides only `id` (a distinct model URI so the two Monaco models
  // don't fight) and `fillHeight` (so it fills the tall dialog body). Both are
  // bound to the same `value` / `onChange`, keeping edits in sync.
  const sharedEditorProps: Omit<TypefoxEditorProps, "id" | "fillHeight"> = {
    value,
    onChange: onValueChange,
    language,
    minHeight: minHeightPx,
    readOnly,
    placeholder,
    typeDefinitions,
    templateProperties,
    shellEnvVars,
    markers,
    acquireTypes,
    acquireResetKey,
    sdkTypes,
    sdkTypesResetKey,
    importablePackages,
    deferInit,
  };

  const dialogTitle = title ?? popoutTitle({ language });

  return (
    <div className={cn("flex items-start", EDITOR_FRAME)}>
      {/* The field's id, so a jump to its problem lands in the code. It takes
          the focus itself until Monaco is there. */}
      <div id={id} tabIndex={-1} data-editor-body className="min-w-0 flex-1 outline-none">
        {TypefoxEditor ? (
          <TypefoxEditor id={editorId} {...sharedEditorProps} />
        ) : (
          <EditorLoadingFallback minHeightPx={minHeightPx} />
        )}
      </div>
      {allowPopout && (
        // In the corner, but in its own column, never over the code: an
        // overlay covered the end of lines 1-3 (visual QA 06-21).
        <IconButton
          label="Expand editor"
          icon={<Maximize2 aria-hidden />}
          size="sm"
          className="m-0.5"
          onClick={() => setPopoutOpen(true)}
        />
      )}
      <Dialog open={popoutOpen} onOpenChange={setPopoutOpen}>
        {/* Tall flex column: override the default `overflow-y-auto` so the
            editor (not the dialog) scrolls internally, and give the body a
            fixed tall height so the `fillHeight` editor has something to fill. */}
        <DialogContent
          size="full"
          className="flex h-[85dvh] flex-col overflow-hidden overflow-y-hidden"
        >
          <DialogHeader>
            <DialogTitle>{dialogTitle}</DialogTitle>
          </DialogHeader>
          {/* The second Monaco instance only mounts while the dialog is open,
              so there's no double-editor cost when closed. Distinct
              `${id}-popout` id => distinct model URI. */}
          {popoutOpen && TypefoxEditor && (
            <div className={cn("min-h-0 flex-1", EDITOR_FRAME)}>
              <div data-editor-body className="h-full">
              <TypefoxEditor
                id={`${editorId}-popout`}
                fillHeight
                {...sharedEditorProps}
              />
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
};

export type {
  CodeEditorProps,
  CodeEditorLanguage,
  TemplateProperty,
  ShellEnvVar,
  EditorMarker,
  AcquireTypes,
  AcquiredTypeFile,
} from "./types";

export {
  generateTypeDefinitions,
  type GenerateTypesOptions,
} from "./generateTypeDefinitions";

export {
  healthcheckScriptContext,
  integrationScriptContext,
  type ScriptEditorContext,
} from "./scriptContext";
