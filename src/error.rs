use std::fmt;

#[derive(Debug)]
pub enum Error {
    /// A registry rule said no; the code is translated by the screens.
    Rule(String),
    /// Anything unexpected.
    Other(String),
    /// A rule, with what the computer said about why.
    Explained(String, String),
    /// Which of several photos stopped the save (counted from 0).
    Row(usize, Box<Error>),
}

pub type Result<T> = std::result::Result<T, Error>;

impl Error {
    pub fn code(&self) -> &str {
        match self {
            Error::Rule(code) | Error::Explained(code, _) => code,
            Error::Other(_) => "server_error",
            Error::Row(_, inner) => inner.code(),
        }
    }
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Error::Rule(code) => f.write_str(code),
            Error::Other(message) => f.write_str(message),
            Error::Explained(code, detail) => write!(f, "{code}: {detail}"),
            Error::Row(row, inner) => write!(f, "photo {}: {inner}", row + 1),
        }
    }
}

impl std::error::Error for Error {}

impl From<rusqlite::Error> for Error {
    fn from(e: rusqlite::Error) -> Self {
        Error::Other(e.to_string())
    }
}

impl From<std::io::Error> for Error {
    fn from(e: std::io::Error) -> Self {
        Error::Other(e.to_string())
    }
}

pub fn fail<T>(code: &str) -> Result<T> {
    Err(Error::Rule(code.into()))
}
