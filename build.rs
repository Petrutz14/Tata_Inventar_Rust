// The screens are built by Vite and then embedded in the program (see src/app.rs).
fn main() {
    println!("cargo:rerun-if-changed=client/dist");
    if !std::path::Path::new("client/dist/index.html").exists() {
        panic!("Build the screens first: npm ci && npm run build");
    }
}
