import unittest
from pathlib import Path
from unittest.mock import patch
import recipe_session as recipes
import studio_director as director
from visual_methods import DRAWINGS, BY_METHOD, STYLE_SENTENCE, RULES


class Boundaries(unittest.TestCase):
    def test_adapters(self):
        self.assertEqual(len(DRAWINGS),len(BY_METHOD))
        for label, method in DRAWINGS.items():
            self.assertIn(method, RULES)
            self.assertEqual(STYLE_SENTENCE.fullmatch('第1章改用'+label)[2],label)
            self.assertTrue(Path(__file__).with_name(method+'-scene.js').is_file())

    def test_no_partial_book(self):
        doc={'id':'demo','dialog':None}
        self.assertIn('损坏',recipes.handle(doc,'查看配方')['message'])
        self.assertNotIn('recipeBook',doc)

    def test_no_spawn_on_missing_model(self):
        with patch.object(director,'PROCESS',None), patch.object(director,'model_env',return_value={'NARRALENS_GGUF':str(Path(__file__).parent)}), patch.object(director.sp,'Popen') as spawn:
            with self.assertRaisesRegex(ValueError,'model unavailable'):
                director.prepare_model()
            spawn.assert_not_called()
