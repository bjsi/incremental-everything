#!/usr/bin/env python3
"""spoken_script.py and tts.respell with a stand-in for the AI and for tts.json: no network, no cost.

    python3 scripts/test_spoken_script.py
"""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent / 'media_bridge'))
import spoken_script as sp  # noqa: E402

tts = sp._tts()
CONFIG = {
    'spokenAs': {
        'en': {'MSC.1/Circ.1580(DP Systems)': 'Circular MSC 1580, on DP Systems', 'MSC.1/Circ.1580': 'Circular MSC 1580, on DP Systems',
               'A.601(15)': 'Resolution A 601, on Manoeuvring Information', 'MN': 'nautical miles'},
        'pt': {'MSC.1/Circ.1580': 'Circular MSC 1580, sobre DP Systems', 'A.601(15)': 'Resolução A 601, sobre Manoeuvring Information',
               'euleriano': 'oileriano'},
    },
    'names': {'pt': {'Mesquita': 'Mesquita: masculino (o autor)', 'SOLAS': 'SOLAS: feminino (a Convenção)', 'Nayak': 'Nayak: masculino (o autor)',
                     'MSC.1/Circ.1580': 'MSC.1/Circ.1580(DP Systems): feminino (a Circular), dito "Circular MSC 1580, sobre DP Systems"'}},
}
CITE = 'Circular MSC 1580, on DP Systems'


class SpokenScriptTest(unittest.TestCase):
    def setUp(self):
        self.old = tts.config, sp.run_cli, sp.run_agy
        tts.config = lambda: CONFIG

    def tearDown(self):
        tts.config, sp.run_cli, sp.run_agy = self.old

    def answers(self, *replies):
        left, asked = list(replies), []

        def run(system, user, model):
            asked.append(user)
            return {'text': left.pop(0), 'via': 'antigravity', 'model': model, 'costUsd': 0.0}
        sp.run_agy = run
        return asked

    def test_a_reference_is_not_said_twice(self):
        for lang, text, said in [
            ('en', 'Resolution A.601(15), paragraph 1', 'Resolution A 601, on Manoeuvring Information, paragraph 1'),
            ('pt', 'A Resolução A.601(15) pede', 'A Resolução A 601, sobre Manoeuvring Information pede'),
            ('en', 'A.601(15) asks', 'Resolution A 601, on Manoeuvring Information asks'),
            ('en', 'MSC.1/Circ.1580 on DP Systems says: x', CITE + ' says: x'),
            ('en', 'MSC.1/Circ.1580 (DP Systems) says: x', CITE + ' says: x'),
            ('pt', 'a MSC.1/Circ.1580, sobre <en>DP Systems</en>, pede', 'a Circular MSC 1580, sobre DP Systems, pede'),
            ('en', 'MSC.1/Circ.1580 on DP Systemsx', CITE + ' on DP Systemsx'),
            ('en', '5 MN on DP Systems', '5 nautical miles on DP Systems'),
            ('pt', 'O método euleriano', 'O método oileriano'),
        ]:
            self.assertEqual(tts.respell(lang, text), said)

    def test_the_writer_is_told_how_to_say_a_reference(self):
        self.assertIn(f'"{CITE}"', sp.names_part('see MSC.1/Circ.1580(DP Systems), p. 10', 'en'))
        self.assertEqual(sp.names_part('nothing cited', 'en'), '')
        self.assertIn('Mesquita: masculino', sp.names_part('Mesquita, seção 1', 'pt'))

    def test_a_book_is_named_in_full_once_in_a_row(self):
        got = sp.short_again(f'{CITE} says: one.\nOwn words.\n{CITE}, says: two.\nNayak says: three.\n{CITE} says: four.').split('\n')
        self.assertEqual(got, [f'{CITE} says: one.', 'Own words.', 'The circular also says: two.', 'Nayak says: three.', f'{CITE} says: four.'])
        got = sp.short_again('[pt] Mesquita diz: um.\n[pt] Texto.\n[pt] Mesquita diz: dois.\n[pt] A SOLAS diz: a.\n[pt] A SOLAS diz: b.').split('\n')
        self.assertEqual(got[2], '[pt] Mesquita também diz: dois.')
        self.assertEqual(got[4], '[pt] A SOLAS também diz: b.')
        self.assertEqual(sp.short_again('The pilot says: a.\nThe pilot says: b.'), 'The pilot says: a.\nThe pilot says: b.')
        self.assertEqual(sp.short_again('Nayak says: a.\nNayak says: b.', {'Nayak says: b.'}), 'Nayak says: a.\nNayak says: b.')

    def test_the_ai_s_remarks_are_never_kept(self):
        asked = self.answers('One line.\n\nWait — I must output only the script.', 'One line.')
        self.assertEqual(sp.write('adapted', 'One line.', 'en')['script'], 'One line.')
        self.assertEqual(len(asked), 2)
        self.answers(*['Hmm, one line.'] * 3)
        with self.assertRaises(sp.LLMError):
            sp.write('adapted', 'One line.', 'en')

    def test_the_note_s_own_words_are_no_remark(self):
        self.answers('Correction, my present speed is 12 knots.')
        self.assertIn('Correction', sp.write('adapted', '- Correction, my present speed is 12 knots.', 'en')['script'])


if __name__ == '__main__':
    unittest.main()
