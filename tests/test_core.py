import unittest,tempfile
from pathlib import Path
from collector import Decoder,ms
from database import DB
from engine import ranking
class Tests(unittest.TestCase):
 def test_parser(self):
  d=Decoder()
  grid='grid||<tr data-id="r0"><td data-id="c4" data-type="no">N</td><td data-id="c5" data-type="dr">Piloto</td><td data-id="c6" data-type="llp">Ult</td><td data-id="c7" data-type="tlp">V</td></tr><tr data-id="r1"><td data-id="r1c4">14</td><td data-id="r1c5">A</td><td data-id="r1c6">58.123</td><td data-id="r1c7">1</td></tr>'
  self.assertEqual(d.feed(grid)[0]['ms'],58123)
  self.assertEqual(d.feed('r1c7|tn|2'),[])
  self.assertEqual(d.feed('r1c6|tn|58.123')[0]['count'],2)
  self.assertIsNone(ms('+1.333'))
 def test_storage(self):
  with tempfile.TemporaryDirectory() as t:
   path=Path(t)/'db';d=DB(path);r=dict(kart='14',count=1,ms=58000,driver='A',best=58000)
   d.observe('lucas',r);r['count']=2;d.observe('lucas',r);d.observe('lucas',r);r['count']=3;d.observe('lucas',r)
   self.assertEqual(len(d.laps('lucas','real',0)),2);self.assertEqual(d.laps('lucas','demo',0),[])
   d.conn.close();d=DB(path);d.observe('lucas',r);self.assertEqual(len(d.laps('lucas','real',0)),2)
 def test_ranking(self):
  rows=[dict(kart=k,ms=m,session='s',driver='A') for k,m in [('1',58000),('2',58600)] for _ in range(8)]
  rows.append(dict(kart='1',ms=90000,session='s',driver='A'))
  r=ranking(rows);self.assertEqual(r[0]['kart'],'1');self.assertEqual(r[0]['valid'],8);self.assertGreater(r[0]['score'],r[1]['score'])
if __name__=='__main__':unittest.main()
