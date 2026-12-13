from pathlib import Path
import json,html
D=Path('dist/client')
rows=json.loads((D/'catalog.js').read_text('utf8').split('=',1)[1])
quiz=Path('ew-quiz.txt').read_text('utf8').strip().splitlines()
template=Path('ew-template.html').read_text('utf8')
labs=[
 ('波形與週期','試著把同一段空間裡的波峰數加倍，觀察相鄰波峰之間的距離。圖中的金色圓點標出了波峰。','波峰數'),
 ('像素與海岸線','藍色代表海洋，綠色代表陸地。調整同一片區域的網格密度，看看海岸線如何變化。','網格密度'),
 ('取樣與時間','藍線是連續變化的示例，金色是實際記錄的時刻。把滑桿移到 2，再慢慢增加取樣次數。','時間區間數'),
 ('光速與距離','把右邊的光點移遠，觀察光傳遞所需的時間。圖中只計算真空中的單程時間，未加入設備處理延遲。','距離（萬公里）'),
 ('資料完整率','假設要彙整十筆觀測紀錄。綠色表示已取得，藍色表示待核對。試著移動滑桿，觀察可用的紀錄占多少。','可用紀錄數')]
for row,line in zip(rows[54:],quiz,strict=True):
 id,title,_,desc=row[:4];n=int(id[2:])
 mode=next((j for j,ids in enumerate([[4,5,6,9,11,12,16,17,18,20,24,32,33,34,35,36,41,43,46,48,53,58],[14,15,19,21,23,25,28,30,37,38,42,44,50,51,52,56],[3,22,26,27,29,39,40,47,57],[2,7,10,13,45]]) if n in ids),4)
 lab,tip,label=labs[mode]
 q,a,b,why=line.split('|')
 answer=(n*7%11)%2
 if answer:a,b=b,a
 page=template
 for k,v in [('title',title),('id',id),('desc',desc),('label',label),('lab',lab),('tip',tip),('mode',mode),('answer',answer),('why',why),('q',q),('a',a),('b',b)]:page=page.replace('@'+k,html.escape(str(v)))
 assert '>'+label+'</label>' in page and '@' not in page and len(desc.split('。'))<=3
 (D/(id+'.html')).write_text(page,'utf8')
print('58 HTML pages')

