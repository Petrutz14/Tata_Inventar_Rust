//! Reading loosely typed form input the same way the Node version does
//! (numbers may arrive as text, and a missing field differs from an empty one).

use serde_json::{Map, Value};

pub type Input = Map<String, Value>;

/// JavaScript's `value ?? fallback`: a missing or null field takes the fallback.
pub fn or<'a>(value: Option<&'a Value>, fallback: &'a Value) -> &'a Value {
    match value {
        Some(Value::Null) | None => fallback,
        Some(v) => v,
    }
}

fn string(value: &Value) -> String {
    match value {
        Value::Null => String::new(),
        Value::String(s) => s.clone(),
        Value::Bool(b) => b.to_string(),
        Value::Number(n) => match (n.as_i64(), n.as_f64()) {
            (Some(i), _) => i.to_string(),
            (None, Some(f)) => f.to_string(),
            _ => n.to_string(),
        },
        Value::Array(items) => items.iter().map(string).collect::<Vec<_>>().join(","),
        Value::Object(_) => "[object Object]".into(),
    }
}

fn space(c: char) -> bool {
    c == '\u{feff}' || (c.is_whitespace() && c != '\u{85}')
}

/// `String(value ?? '')`
pub fn raw_text(value: Option<&Value>) -> String {
    value.map(string).unwrap_or_default()
}

/// `String(value ?? '').trim()`
pub fn text(value: Option<&Value>) -> String {
    raw_text(value).trim_matches(space).to_string()
}

pub fn blank(value: Option<&Value>) -> bool {
    text(value).is_empty()
}

pub fn parse_number(s: &str) -> f64 {
    let s = s.trim_matches(space);
    if s.is_empty() {
        return 0.0;
    }
    for (prefix, radix) in [("0x", 16), ("0o", 8), ("0b", 2)] {
        if s.len() > 2 && s.is_char_boundary(2) && s[..2].eq_ignore_ascii_case(prefix) {
            return u64::from_str_radix(&s[2..], radix).map_or(f64::NAN, |n| n as f64);
        }
    }
    // Rust also reads "inf" and "nan", which JavaScript does not.
    let unsigned = s.strip_prefix(['+', '-']).unwrap_or(s);
    if unsigned != "Infinity" && !unsigned.starts_with(|c: char| c.is_ascii_digit() || c == '.') {
        return f64::NAN;
    }
    s.parse().unwrap_or(f64::NAN)
}

/// `Number(value)`; a missing field is NaN.
pub fn number(value: Option<&Value>) -> f64 {
    match value {
        None => f64::NAN,
        Some(Value::Null) => 0.0,
        Some(Value::Bool(b)) => f64::from(u8::from(*b)),
        Some(Value::Number(n)) => n.as_f64().unwrap_or(f64::NAN),
        Some(Value::Object(_)) => f64::NAN,
        Some(v) => parse_number(&string(v)),
    }
}

pub fn integer(n: f64) -> Option<i64> {
    (n.is_finite() && n.fract() == 0.0 && n.abs() < 9e15).then_some(n as i64)
}

pub fn truthy(value: Option<&Value>) -> bool {
    match value {
        None | Some(Value::Null) => false,
        Some(Value::Bool(b)) => *b,
        Some(Value::Number(n)) => n.as_f64() != Some(0.0),
        Some(Value::String(s)) => !s.is_empty(),
        Some(_) => true,
    }
}

/// A number as JSON, written like JavaScript does: 150, not 150.0.
pub fn json_number(n: f64) -> Value {
    match integer(n) {
        Some(i) => Value::from(i),
        None => Value::from(n),
    }
}

/// Lenient like Node's `Buffer.from(text, 'base64')`: stray characters are skipped.
pub fn base64(text: &str) -> Vec<u8> {
    let mut out = Vec::with_capacity(text.len() / 4 * 3);
    let (mut bits, mut have) = (0u32, 0);
    for c in text.bytes() {
        let value = match c {
            b'A'..=b'Z' => c - b'A',
            b'a'..=b'z' => c - b'a' + 26,
            b'0'..=b'9' => c - b'0' + 52,
            b'+' | b'-' => 62,
            b'/' | b'_' => 63,
            b'=' => break,
            _ => continue,
        };
        bits = (bits << 6) | u32::from(value);
        have += 6;
        if have >= 8 {
            have -= 8;
            out.push((bits >> have) as u8);
        }
    }
    out
}
