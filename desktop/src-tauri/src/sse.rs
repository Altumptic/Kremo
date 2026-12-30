//! Incremental parser of a server-sent event stream.

/// One dispatched event: its id, if any, and its joined data lines.
#[derive(Debug, PartialEq)]
pub struct SseEvent {
    pub id: Option<String>,
    pub data: String,
}

/// Buffers raw bytes and decodes only complete lines, so a multi-byte UTF-8
/// character split across network chunks is never corrupted.
#[derive(Default)]
pub struct SseParser {
    buf: Vec<u8>,
    id: Option<String>,
    data: Vec<String>,
}

impl SseParser {
    pub fn push(&mut self, chunk: &[u8]) -> Vec<SseEvent> {
        self.buf.extend_from_slice(chunk);
        let mut events = Vec::new();
        let mut start = 0;
        while let Some(len) = self.buf[start..].iter().position(|&b| b == b'\n') {
            let mut line = &self.buf[start..start + len];
            if line.last() == Some(&b'\r') {
                line = &line[..line.len() - 1];
            }
            let line = String::from_utf8_lossy(line).into_owned();
            start += len + 1;
            if line.is_empty() {
                let id = self.id.take();
                if !self.data.is_empty() {
                    events.push(SseEvent {
                        id,
                        data: std::mem::take(&mut self.data).join("\n"),
                    });
                }
                continue;
            }
            let (field, value) = line.split_once(':').unwrap_or((line.as_str(), ""));
            let value = value.strip_prefix(' ').unwrap_or(value);
            match field {
                "data" => self.data.push(value.to_string()),
                "id" => self.id = Some(value.to_string()),
                _ => {}
            }
        }
        self.buf.drain(..start);
        events
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_cyrillic_split_across_chunks() {
        let text = "id: a-1\ndata: {\"t\":\"Привіт\"}\n\n".as_bytes();
        for cut in 0..text.len() {
            let mut p = SseParser::default();
            let mut events = p.push(&text[..cut]);
            events.extend(p.push(&text[cut..]));
            assert_eq!(
                events,
                vec![SseEvent {
                    id: Some("a-1".into()),
                    data: "{\"t\":\"Привіт\"}".into()
                }]
            );
        }
    }

    #[test]
    fn skips_comments_and_handles_crlf() {
        let mut p = SseParser::default();
        let events = p.push(b": ping\r\n\r\ndata: a\r\ndata: b\r\n\r\n");
        assert_eq!(
            events,
            vec![SseEvent {
                id: None,
                data: "a\nb".into()
            }]
        );
    }
}
