/**
 * Find notification senders that do not say whether their message is a
 * recovery. A channel can be told to leave recoveries out (a phone call does
 * by default), and it recognizes one only by `stage` on the message, never by
 * its text.
 *
 * Every `notifyFollowers` input is an object literal with `alertTypeId` and
 * `about`. Each one must set `stage`, or carry a
 * `// notification-stage-none: <reason>` comment inside the literal. The
 * message of a problem kind must take it from `problemMessageStage`, which is
 * the one place that knows that `recovered` is over.
 */
import ts from "typescript";

export interface MissingStage {
  file: string;
  line: number;
  problem: "no stage" | "stage not from problemMessageStage";
}

const OPT_OUT = /\/\/ notification-stage-none: \S+/;

export function findMissingStages({
  file,
  source,
}: {
  file: string;
  source: string;
}): MissingStage[] {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const isProblemKind = source.includes("ProblemNotifyContext");
  const found: MissingStage[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isObjectLiteralExpression(node)) {
      const members = new Map(
        node.properties.flatMap((property) =>
          property.name && ts.isIdentifier(property.name)
            ? [[property.name.text, property] as const]
            : [],
        ),
      );
      if (members.has("alertTypeId") && members.has("about") && !OPT_OUT.test(node.getText(tree))) {
        const stage = members.get("stage");
        const line = tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1;
        if (stage === undefined) {
          found.push({ file, line, problem: "no stage" });
        } else if (isProblemKind && !stage.getText(tree).includes("problemMessageStage(")) {
          found.push({ file, line, problem: "stage not from problemMessageStage" });
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return found;
}
