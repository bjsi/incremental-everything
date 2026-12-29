#!/usr/bin/env python3
"""Tests for what ai_ocr_helper.py sends to a corpus provider or a source finder
(docs/Corpus-Provider.md), with a mock program that records each request.

    python3 scripts/test_corpus_provider.py
"""
import json
import os
import shlex
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))
import ai_ocr_helper as helper  # noqa: E402

KB = '0123456789abcdef01234567'
ITEMS = [{'remId': 'R', 'ancestors': ['P'], 'texts': ['front']}]
MOCK = '''import json, sys
request = json.load(sys.stdin)
with open(sys.argv[1], 'w') as f:
    json.dump(request, f)
json.dump({'name': 'Mock', 'capabilities': ['find-source'], 'items': []}, sys.stdout)
'''


class ProviderRequest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = Path(tmp.name)
        self.got = self.dir / 'request.json'
        script = self.dir / 'mock_provider.py'
        script.write_text(MOCK)
        self.command = shlex.join([sys.executable, str(script), str(self.got)])
        # The user's own configuration files must never be run by a test.
        for name in ('CORPUS_PROVIDER_CONFIG', 'SOURCE_FINDER_CONFIG'):
            patch = mock.patch.object(helper, name, self.dir / 'none.json')
            patch.start()
            self.addCleanup(patch.stop)

    def sent(self, handler, req, legacy=False):
        """What the program receives when the helper handles `req`."""
        env = {'IR_CORPUS_PROVIDER': '' if legacy else self.command,
               'IR_SOURCE_FINDER': self.command if legacy else ''}
        with mock.patch.dict(os.environ, env):
            self.assertTrue(handler(req, {})['available'])
        return json.loads(self.got.read_text())

    def test_corpus_op_carries_the_kb(self):
        req = {'op': 'suggest-parent', 'items': ITEMS, 'kbId': KB}
        self.assertEqual(self.sent(helper.handle_corpus, req), req)

    def test_find_source_carries_the_kb_on_both_routes(self):
        want = {'op': 'find-source', 'kbId': KB, 'items': ITEMS}
        self.assertEqual(self.sent(helper.handle_find_source, {'items': ITEMS, 'kbId': KB}), want)
        self.assertEqual(self.sent(helper.handle_corpus, {'op': 'find-source', 'items': ITEMS, 'kbId': KB}), want)

    def test_no_kb_no_field(self):
        self.assertNotIn('kbId', self.sent(helper.handle_corpus, {'op': 'suggest-parent', 'items': ITEMS}))
        self.assertNotIn('kbId', self.sent(helper.handle_find_source, {'items': ITEMS}))

    def test_add_figure_keeps_its_own_field(self):
        req = {'op': 'add-figure', 'knowledgeBaseId': KB, 'kbId': KB}
        self.assertEqual(self.sent(helper.handle_corpus, req), req)

    def test_status_is_unchanged(self):
        self.assertEqual(self.sent(helper.handle_corpus, {'op': 'status', 'kbId': KB}), {'op': 'status'})

    def test_legacy_source_finder_is_unchanged(self):
        for handler, req in ((helper.handle_find_source, {'items': ITEMS, 'kbId': KB}),
                             (helper.handle_corpus, {'op': 'find-source', 'items': ITEMS, 'kbId': KB})):
            self.assertEqual(self.sent(handler, req, legacy=True), {'items': ITEMS})


if __name__ == '__main__':
    unittest.main()
