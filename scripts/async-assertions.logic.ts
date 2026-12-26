import ts from "typescript";

/**
 * `expect(promise).rejects.toThrow()` returns a promise. Since Bun 1.5 the test
 * does not stop for it, so without `await` the code after it runs first and the
 * assertion can end up checking a later state, or nothing at all.
 */
export function unawaitedAsyncAssertions({
  file,
  source,
}: {
  file: string;
  source: string;
}): string[] {
  const sourceFile = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const findings: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isExpressionStatement(node) && isAsyncAssertion(node.expression)) {
      const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart());
      findings.push(`${file}:${line + 1}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return findings;
}

/** Whether the call chain goes through `.rejects` or `.resolves` and starts at `expect`. */
function isAsyncAssertion(expression: ts.Expression): boolean {
  if (!ts.isCallExpression(expression)) return false;
  let current: ts.Expression = expression;
  let isAsync = false;
  for (;;) {
    if (ts.isCallExpression(current)) {
      current = current.expression;
    } else if (ts.isPropertyAccessExpression(current)) {
      if (current.name.text === "rejects" || current.name.text === "resolves") isAsync = true;
      current = current.expression;
    } else {
      return isAsync && ts.isIdentifier(current) && current.text === "expect";
    }
  }
}
