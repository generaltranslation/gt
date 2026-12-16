// Type-level tests, checked by `tsc --noEmit` (not run by vitest). They
// mirror the mistakes section of the tagged-gt DX prototype.
import {
  date,
  derive,
  n,
  num,
  part,
  plural,
  select,
  ordinal,
  t,
  time,
  type GT,
} from '../../index';

declare const gt: GT;
declare const name: string;
declare const count: number;
declare const who: string;
declare const role: 'admin' | 'member';
declare const status: 'in-progress' | 'done';
declare const price: number;
declare const due: Date;
declare const input: string;
declare const currency: string;
declare const timeZone: string;
declare const digits: number;
declare const percentOrCurrency: 'percent' | 'currency';
declare const meterUnit: `${string}meter`;
const labels = { admin: 'Admin', member: 'Member' } as const;
function getRole() {
  return flag ? 'admin' : 'member';
}
function getRoleLabel() {
  return `role: ${getRole()}` as const;
}
enum Plan {
  Free = 'free',
  Pro = 'pro',
}
declare const plan: Plan;
declare const flag: boolean;
declare const category: 'admin' | 'other';
const planBranches = { [Plan.Free]: 'Free', [Plan.Pro]: 'Pro' } as const;
const indexedBranches: Record<string, 'Yes' | 'No'> & { other: 'No' } = {
  yes: 'Yes',
  other: 'No',
};
const optionalBranches: { admin: 'Admin'; member?: 'Member' } = {
  admin: 'Admin',
};
const optionalOther: { other?: 'Someone' } = {};
const exhaustiveOptionalOther: {
  admin: 'Admin';
  member: 'Member';
  other?: 'Guest';
} = { admin: 'Admin', member: 'Member', other: 'Guest' };
const exhaustiveOptionalOtherWithValues: {
  admin: 'Admin';
  member: 'Member';
  other?: string;
} = { admin: 'Admin', member: 'Member' };
const counted = part`${n} items`;
const plain = part`plain`;
const exhaustiveOptionalOtherLiteralOrPart: {
  admin: 'Admin';
  member: 'Member';
  other?: 'Guest' | typeof plain;
} = { admin: 'Admin', member: 'Member' };
const exhaustiveOptionalOtherStringOrPart: {
  admin: 'Admin';
  member: 'Member';
  other?: string | typeof plain;
} = { admin: 'Admin', member: 'Member' };
declare const stringOrPart: string | typeof plain;

export function validUsage(): string[] {
  return [
    gt`Hello, world!`,
    gt`Hello, ${{ name }}!`,
    t`Hello, ${input}`,
    gt`${count} items, flag ${flag}`,
    t({ context: 'button: save a file' })`Save`,
    gt({ maxChars: 10, requiresReview: true })`Save`,
    // @ts-expect-error a gt is bound to one locale
    gt({ locale: 'fr' })`Save`,
    gt`You have ${plural({ count }, { one: part`${n} item`, other: part`${n} items` })}.`,
    gt`${plural({ count }, { '=0': 'None', one: part`${n} from ${{ who }}`, other: part`${n} from ${who}` })}`,
    gt`${ordinal({ count }, { one: part`${n}st`, other: part`${n}th` })}`,
    gt`${select({ role }, { admin: 'Admin', member: 'Member' })}`,
    gt`${select({ role }, { admin: 'Admin', other: 'Someone' })}`,
    gt`${select({ who }, { other: 'Someone' })}`,
    gt`${plural({ count }, { '=0': 'None', other: `Some` })}`,
    gt`${plural({ count }, { '=-1': 'Overdrawn', other: 'Fine' })}`,
    gt`${plural({ count }, { other: part`${part`${n}`} items` })}`,
    gt`${plural({ count }, { other: part`${select({ role }, { admin: 'Admins', other: 'People' })} ${n}` })}`,
    gt`${select({ status }, { done: 'Done', other: 'Running' })}`,
    gt`Signed in as ${derive(role)}`,
    gt`Signed in as ${derive(labels[role])}`,
    gt`Signed in as ${derive(getRole())}`,
    gt`Signed in as ${derive(getRoleLabel())}`,
    gt`Total: ${num({ price }, { style: 'currency', currency: 'USD' })}`,
    gt`Due ${date({ due }, { style: 'medium' })}`,
    gt`${plural(count, { one: 'One file', other: part`${n} files` })}`,
    gt`${ordinal(count, { one: part`${n}st`, other: part`${n}th` })}`,
    gt`${select(role, { admin: 'Admin', member: 'Member' })}`,
    gt`${select(who, { admin: 'Admin', other: 'Someone' })}`,
    gt`Total: ${num(price, { style: 'currency', currency: 'USD' })}`,
    gt`Due ${date(due, { style: 'medium' })} or ${date(0)}`,
    // Formatting context may be dynamic; message options are literals.
    gt`Total: ${num({ price }, { style: 'currency', currency, currencyDisplay: 'code' })}`,
    gt`${num({ price }, { style: 'percent', maximumFractionDigits: digits })}`,
    gt`${num({ price }, { style: 'unit', unit: 'kilometer', unitDisplay: 'long' })}`,
    gt`${num({ price }, { notation: 'compact' })}`,
    gt`Due ${date({ due }, { style: 'medium', timeZone })}`,
    gt`Due ${date({ due }, { month: 'short', day: 'numeric', hour: 'numeric', hourCycle: 'h23' })}`,
    gt`Starts at ${time({ due }, { style: 'short', timeZone })}`,
    gt`Lap ${time({ due }, { minute: '2-digit', second: '2-digit', fractionalSecondDigits: 3 })}`,
    gt`See you ${time(due, { hour: 'numeric', dayPeriod: 'long' })} or ${time(0)}`,
    gt`${select(plan, { free: 'Free', pro: 'Pro' })}`,
    gt`${select({ plan }, { free: 'Free', other: 'Paid' })}`,
    // Computed enum keys are the values the enum compares with.
    gt`${select(plan, { [Plan.Free]: 'Free', [Plan.Pro]: 'Pro' })}`,
    gt`${select({ plan }, { [Plan.Free]: 'Free', [Plan.Pro]: 'Pro' })}`,
    gt`${select(plan, planBranches)}`,
    // other is reachable when 'other' is one of the values.
    gt`${select(category, { admin: 'Admin', other: 'Other' })}`,
    gt`${select({ category }, { admin: 'Admin', other: 'Other' })}`,
    gt`${select('other', { other: 'Other' })}`,
    // An exhaustive select may keep other for a value outside its type.
    gt`${select({ role }, { admin: 'Admin', member: 'Member', other: 'Someone' })}`,
    gt`${select(role, { admin: 'Admin', member: 'Member', other: 'Someone' })}`,
    gt`${select(plan, { free: 'Free', pro: 'Pro', other: 'Paid' })}`,
    gt`${select(role, exhaustiveOptionalOther)}`,
    gt`${select({ role }, exhaustiveOptionalOther)}`,
    gt`${select(role, exhaustiveOptionalOtherLiteralOrPart)}`,
    // An index-signature map with a required other covers any value.
    gt`${select(who, indexedBranches)}`,
    // A part that may use `n` is fine in a plural branch.
    gt`${plural({ count }, { other: part`${flag ? counted : plain}` })}`,
  ];
}

export function mistakes(): unknown[] {
  return [
    // @ts-expect-error non-literal message
    gt(input),

    // @ts-expect-error a bare Date, which needs date() to be formatted
    gt`Due ${due}`,

    // @ts-expect-error a named Date
    gt`Due ${{ due }}`,

    // @ts-expect-error a value that may be a Date
    gt`Due ${Math.random() > 0.5 ? due : 'soon'}`,

    // @ts-expect-error placeholder with two keys
    gt`Hello, ${{ name, who }}`,

    // @ts-expect-error placeholder without a name
    gt`Hello, ${{}}`,

    // @ts-expect-error plural of a string
    gt`${plural({ n: 'three' }, { other: 'x' })}`,

    // @ts-expect-error plural without `other`
    gt`${plural({ n: 1 }, { one: 'x' })}`,

    // @ts-expect-error branch with a value, which needs part
    gt`${plural({ count }, { one: 'One', other: `${count} items` })}`,

    // @ts-expect-error branch with a variable, which needs part
    gt`${select({ role }, { admin: `Admin ${name}`, member: 'Member' })}`,

    // @ts-expect-error branch typed string, which may hold values
    gt`${plural({ count }, { other: input })}`,

    // @ts-expect-error typo'd plural category
    gt`${plural({ count }, { onee: 'One', other: 'Many' })}`,

    // @ts-expect-error branch for a value outside the union
    gt`${select({ role }, { admin: 'Admin', member: 'Member', guest: 'Guest' })}`,

    // @ts-expect-error select key ICU cannot write, even for a value in the union
    gt`${select({ status }, { 'in-progress': 'Running', done: 'Done' })}`,

    // @ts-expect-error select key ICU cannot write, next to other
    gt`${select({ who }, { 'non-binary': 'They', other: 'Someone' })}`,

    // @ts-expect-error exact plural key that is not an integer
    gt`${plural({ count }, { '=1.5': 'One and a half', other: 'Many' })}`,

    // @ts-expect-error hex exact plural key, which ICU reads as text
    gt`${plural({ count }, { '=0x10': 'Sixteen', other: 'Many' })}`,

    // @ts-expect-error binary exact plural key
    gt`${ordinal({ count }, { '=0b1': 'First', other: 'Later' })}`,

    // @ts-expect-error =-0, which never matches a count
    gt`${plural({ count }, { '=-0': 'Zero', other: 'Many' })}`,

    // @ts-expect-error select misses 'member' and has no `other`
    gt`${select({ role }, { admin: 'Admin' })}`,

    // @ts-expect-error select over a plain string needs `other`
    gt`${select({ who }, { admin: 'Admin' })}`,

    // @ts-expect-error select with no branches
    gt`${select(role, {})}`,

    // @ts-expect-error named select with no branches
    gt`${select({ role }, {})}`,

    // @ts-expect-error select over a plain string with no branches
    gt`${select(who, {})}`,

    // @ts-expect-error select of a string enum misses 'pro' and has no `other`
    gt`${select(plan, { free: 'Free' })}`,

    // @ts-expect-error unnamed select misses 'member' and has no `other`
    gt`${select(role, { admin: 'Admin' })}`,

    // @ts-expect-error unnamed select over a plain string needs `other`
    gt`${select(who, { admin: 'Admin' })}`,

    // @ts-expect-error unnamed select branch for a value outside the union
    gt`${select(role, { admin: 'Admin', member: 'Member', guest: 'Guest' })}`,

    // @ts-expect-error unnamed plural of a string
    gt`${plural('three', { other: 'x' })}`,

    // @ts-expect-error unnamed date of a string
    date('2024-01-01'),

    // @ts-expect-error typo'd option
    gt({ contxt: 'button' })`Save`,

    // @ts-expect-error number of a string
    num({ price: 'free' }),

    // @ts-expect-error unnamed time of a string
    time('12:00'),

    // @ts-expect-error a number style that is not one literal
    num({ price }, { style: percentOrCurrency, currency }),

    // @ts-expect-error a number style of any string
    num({ price }, { style: input as Intl.NumberFormatOptions['style'] }),

    // @ts-expect-error currency style without a currency
    num({ price }, { style: 'currency' }),

    // @ts-expect-error unit style without a unit
    num({ price }, { style: 'unit' }),

    // @ts-expect-error a unit that is not a literal
    num({ price }, { style: 'unit', unit: input }),

    // @ts-expect-error a unit pattern, which may be many units
    num({ price }, { style: 'unit', unit: meterUnit }),

    // @ts-expect-error a unit without the unit style
    num({ price }, { unit: 'kilometer' }),

    // @ts-expect-error a unit with another style
    num({ price }, { style: 'percent', unit: 'kilometer' }),

    // @ts-expect-error not an option of num()
    num({ price }, { maximumFractionDigit: 1 }),

    // @ts-expect-error not an option of date()
    date({ due }, { timeStyle: 'short' }),

    // @ts-expect-error Intl's name for a date's style is not an option
    date({ due }, { dateStyle: 'medium' }),

    // @ts-expect-error a style combined with fields
    date({ due }, { style: 'medium', hour: 'numeric' }),

    // @ts-expect-error a date field that is not one literal
    date({ due }, { month: input as 'short' | 'long' }),

    // @ts-expect-error a numeric field that is not one literal
    time({ due }, { fractionalSecondDigits: digits as 1 | 2 }),

    // @ts-expect-error time() has no date style
    time({ due }, { dateStyle: 'medium' }),

    // @ts-expect-error Intl's name for a time's style is not an option
    time({ due }, { timeStyle: 'short' }),

    // @ts-expect-error time() has no date fields
    time({ due }, { month: 'short' }),

    // @ts-expect-error a style combined with fields
    time({ due }, { style: 'short', hour: 'numeric' }),

    // An explicit first type argument leaves the options' type uninferred;
    // they are still checked as Intl options.
    num<{ price: number }>({ price }, { style: 'percent' }),

    // @ts-expect-error an unknown style with an explicit type argument
    num<{ price: number }>({ price }, { style: 'banana' }),

    // @ts-expect-error an unknown date style with an explicit type argument
    date<{ due: Date }>({ due }, { style: 'huge' }),

    // @ts-expect-error a date field on time() with an explicit type argument
    time<{ due: Date }>({ due }, { month: 'short' }),

    // @ts-expect-error `n` in a plain template literal, which needs part
    `${n} items`,

    // @ts-expect-error `n` outside a plural
    gt`${n} items`,

    // @ts-expect-error `n` in a part outside a plural
    gt`${part`${n} items`}`,

    // @ts-expect-error `n` next to another value in a select branch
    gt`${select({ role }, { admin: part`${n} from ${{ who }}`, other: 'People' })}`,

    // @ts-expect-error `n` in a select branch
    gt`${select({ role }, { admin: part`${n} admins`, other: 'People' })}`,

    // @ts-expect-error a part that may use `n`, at message level
    gt`${part`${flag ? n : 'none'}`}`,

    // @ts-expect-error a part that may hold a counted part, in a select branch
    gt`${select({ role }, { admin: part`${flag ? counted : plain}`, member: 'M' })}`,

    // @ts-expect-error a typed map whose member branch may be missing
    gt`${select({ role }, optionalBranches)}`,

    // @ts-expect-error a typed map whose other branch may be missing
    gt`${select(who, optionalOther)}`,

    // @ts-expect-error an exhaustive typed map whose optional other may hold values
    gt`${select(role, exhaustiveOptionalOtherWithValues)}`,

    // @ts-expect-error an optional other that may be a string with values or a part
    gt`${select(role, exhaustiveOptionalOtherStringOrPart)}`,

    // @ts-expect-error a plural branch that may be a string with values or a part
    gt`${plural({ count }, { other: stringOrPart })}`,

    // @ts-expect-error `n` in a select inside a plural, where ICU resets it
    gt`${plural({ count }, { other: part`${select({ role }, { admin: part`${n} admins`, other: 'People' })}` })}`,

    // @ts-expect-error placeholder with two keys inside part
    part`from ${{ name, who }}`,

    // @ts-expect-error derive() of any string
    derive(name),

    // @ts-expect-error derive() of a union with any string
    derive(role === 'admin' ? 'Admin' : name),

    // @ts-expect-error derive() of a template pattern
    derive(`dear ${name}` as const),
  ];
}
