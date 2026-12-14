import * as v from 'valibot';
import { isNode, LineCounter, parseDocument } from 'yaml';
import { isRecord } from './json.ts';

const name = v.pipe(v.string(), v.trim(), v.nonEmpty());
const fieldTypes = ['parameterTypes', 'optionTypes', 'propertyTypes'] as const;
const inference = v.pipe(
  v.array(v.picklist([...fieldTypes, 'optionality', 'returnType'])),
  v.nonEmpty(),
  v.check(
    (keys) => new Set(keys).size === keys.length,
    'Duplicate inference option.'
  ),
  v.check(
    (keys) => fieldTypes.filter((key) => keys.includes(key)).length <= 1,
    'Choose one of parameterTypes, optionTypes or propertyTypes.'
  ),
  v.check(
    (keys) => !keys.includes('propertyTypes') || !keys.includes('returnType'),
    'An object has no returnType.'
  )
);

const sdkSchema = v.variant('from', [
  v.strictObject({
    from: v.optional(v.never()),
    checkExamples: v.literal(true),
  }),
  v.pipe(
    v.strictObject({
      from: name,
      symbol: name,
      infer: inference,
      returnAnchor: v.optional(name),
      checkExamples: v.optional(v.boolean(), false),
    }),
    v.forward(
      v.check(
        ({ infer, returnAnchor }) =>
          !returnAnchor || infer.includes('returnType'),
        'returnAnchor requires returnType.'
      ),
      ['returnAnchor']
    )
  ),
]);

export type SdkReference = Extract<
  v.InferOutput<typeof sdkSchema>,
  { from: string }
>;

export function parseFrontmatter(yaml: string, path: string) {
  const counter = new LineCounter();
  const doc = parseDocument(yaml, { lineCounter: counter });
  const error = doc.errors[0];
  if (error)
    throw new Error(
      `${path}:${counter.linePos(error.pos[0]).line + 1}: Frontmatter must be valid YAML: ${error.message}`
    );
  const data: unknown = doc.toJS();
  if (!isRecord(data) || !Object.hasOwn(data, 'sdk')) return { data };

  function problem(keys: readonly unknown[], message: string) {
    const node = doc.getIn(['sdk', ...keys], true) ?? doc.get('sdk', true);
    // The opening YAML delimiter occupies the first line of the MDX file.
    const line =
      counter.linePos(isNode(node) ? (node.range?.[0] ?? 0) : 0).line + 1;
    return new Error(
      `${path}:${line}: ${['sdk', ...keys].join('.')}: ${message}`
    );
  }

  const result = v.safeParse(sdkSchema, data.sdk);
  if (!result.success) {
    const issue = result.issues[0];
    throw problem(issue.path?.map((item) => item.key) ?? [], issue.message);
  }
  return { data, sdk: result.output, problem };
}
