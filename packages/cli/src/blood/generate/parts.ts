// Blood 0.0.25 represents literal inputs as str, so the extractor enforces their provenance.
export const literalInput = 'str';

// A fragment contributes its final trie state and typed values to the
// enclosing builder. Only the outer message looks up a translation.
export function fragments(count: boolean, exact: boolean): string {
  function presence(type: string, test?: string) {
    if (!exact) return '';
    return `\n    fn present(value: ${type}) -> bool${test ? ' { ' + test + ' }' : ''}`;
  }

  return `priv trait Branch {
    fn absent() -> Self${presence('Self')}
    fn write(value: Self, mut b: Builder)
}

priv fn gt_absent<T: Branch>() -> T { T.absent() }

impl Branch for ${literalInput} {
    fn absent() -> ${literalInput} { "" }${presence(literalInput, '!value.is_empty()')}
    fn write(value: ${literalInput}, mut b: Builder) { b.step(value) }
}

pub struct Fragment {
    priv present: bool = false
    priv data: Builder = Builder {}
}

priv fn gt_fragment() -> Fragment { Fragment { present: true } }

@interpolator
pub fn t.part.begin(holes: u64, static_bytes: u64) -> Fragment {
    gt_fragment()
}

pub fn Fragment.lit(mut f: Fragment, value: ${literalInput}) { f.data.lit(value) }

pub fn Fragment.val<T: Part<Fragment>>(mut f: Fragment, value: T) {
    Part.append(value, mut f.data)
}

pub fn Fragment.finish(move f: Fragment) -> Fragment { move f }

impl Branch for Fragment {
    fn absent() -> Fragment { Fragment {} }${presence('Fragment', 'value.present')}
    fn write(value: Fragment, mut b: Builder) {
        if !value.present { b.step(""); return }
        b.fragment(value.data.state)
        if !value.data.empty {
            b.save(value.data.first.clone())
            for slot in value.data.rest { b.save(slot.clone()) }
        }
    }
}${count ? '\n\n' + countMarker : ''}`;
}

const countMarker = `@derive(Copy)
priv struct Count {}
pub const COUNT: Count = Count {}

impl Part<Fragment> for Count {
    fn append(_value: Count, mut b: Builder) { b.step("count") }
}`;
