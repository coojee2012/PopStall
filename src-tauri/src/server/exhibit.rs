use super::catalog::Theme;

/// Stall page shell. `include_str` path is watched so HTML edits rebuild the app.
pub fn render_exhibit(theme: Theme, title: &str) -> String {
    include_str!("exhibit.bundle.html")
        .replace("{{TITLE}}", &escape_html(title))
        .replace("{{THEME}}", theme.as_str())
}

pub fn escape_html(value: &str) -> String {
    value
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&#39;")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn render_exhibit_substitutes_placeholders() {
        let page = render_exhibit(Theme::Novel, "A & B");
        assert!(page.contains("data-theme=\"novel\""));
        assert!(page.contains("data-stall-title=\"A &amp; B\""));
        assert!(!page.contains("{{TITLE}}"));
        assert!(!page.contains("{{THEME}}"));
    }
}
