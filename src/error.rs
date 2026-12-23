use std::fmt;

#[derive(Debug)]
pub enum Error {
    /// A registry rule said no; the code is translated by the screens.
    Rule(String),
    /// Anything unexpected.
    Other(String),
}

pub type Result<T> = std::result::Result<T, Error>;

impl Error {
    pub fn code(&self) -> &str {
        match self {
            Error::Rule(code) => code,
            Error::Other(_) => "server_error",
        }
    }
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Error::Rule(code) => f.write_str(code),
            Error::Other(message) => f.write_str(message),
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
