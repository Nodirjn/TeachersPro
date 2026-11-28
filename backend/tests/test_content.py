from pathlib import Path

import pytest

from app.services.content import ContentError, parse_duration, read_course_file, upsert_course


@pytest.mark.parametrize(
    ("value", "expected"), [(None, 0), (90, 90), ("18:24", 1104), ("1:02:03", 3723)]
)
def test_parse_duration(value, expected):
    assert parse_duration(value) == expected


async def test_answer_index_is_validated(session, tmp_path: Path):
    file = tmp_path / "broken.yaml"
    file.write_text(
        """
slug: broken
title: Broken
units:
  - number: 1
    title: U
    lessons:
      - number: 1
        title: L
        activities:
          - key: q
            kind: quiz
            title: Quiz
            questions:
              - {id: q1, prompt: "?", options: [a, b], answer: 5}
"""
    )
    with pytest.raises(ContentError, match="out of range"):
        await upsert_course(session, read_course_file(file))
