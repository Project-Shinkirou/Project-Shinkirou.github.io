import runpy
import tempfile
import unittest
from pathlib import Path

sync = runpy.run_path(str(Path(__file__).with_name('sync-aliases.py')))


class SearchAliases(unittest.TestCase):
    def setUp(self):
        self.game = dict(id=123, type=4, name='Original', name_cn='中文名',
                         infobox='|别名={\r\n[简称|AB]\n[樱花、萌放。]\n[Android]\n}\n'
                                 '|链接={\n[VNDB|https://vndb.org/v123]\n}\n|开发= Other')

    def test_patch_only_work(self):
        with tempfile.TemporaryDirectory() as tmp:
            titles = Path(tmp) / "vndb.json"
            titles.write_text('{"vn":{"v17":{}}}')
            patches = Path(tmp) / "catalog-v3"
            patches.mkdir()
            (patches / "demo.json").write_text('{"releases":[{"vn_id":"v1001"},{"vn_id":"v17"}]}')
            self.assertEqual(sync["work_ids"](titles, patches), ["v1001","v17"])

    def test_names_only(self):
        self.assertEqual(sync['bangumi'](self.game), ('v123', ['Original','中文名','AB','樱花、萌放。']))

    def test_ambiguous_and_non_games(self):
        for change in [dict(type=2), dict(id=424578), dict(infobox='https://vndb.org/r123'),
                       dict(infobox=self.game['infobox']+' https://vndb.org/v555')]:
            self.assertIsNone(sync['bangumi']({**self.game, **change}))

    def test_override_rejects_changed_identity(self):
        self.assertIsNone(sync['bangumi'](dict(self.game,id=560072,infobox='')))
        self.assertIsNone(sync['bangumi'](dict(self.game,id=560072,name='とける風花と白うさぎ',date='2026-08-16')))


if __name__ == '__main__':
    unittest.main()
