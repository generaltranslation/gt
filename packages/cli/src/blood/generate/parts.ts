// A branch stays inside the outer GT message. Capture the same literal and
// typed-value events as a top-level tag, without looking up a translation.
export function fragments(): string {
  return `pub struct Fragment {
    present: bool = false
    data: Builder = Builder { capture: true }
}

@interpolator
pub fn t.part.begin(holes: u64, static_bytes: u64) -> Fragment {
    Fragment { present: true }
}

pub fn Fragment.lit(mut f: Fragment, value: str) { f.data.lit(value) }

pub fn Fragment.val<T: Part>(mut f: Fragment, value: T) {
    f.data.val(value)
}

pub fn Fragment.finish(move f: Fragment) -> Fragment { move f }

priv fn Fragment.replay(value: Fragment, mut b: Builder) {
    for token in value.data.tokens { b.step(token) }
    if !value.data.empty {
        b.save(value.data.first.clone())
        for slot in value.data.rest { b.save(slot.clone()) }
    }
}`;
}
