from pathlib import Path
import zipfile,re,json,hashlib
src=Path.home()/'Downloads'/'新增資料夾'/'random_topics_54_episodes_individual_zips'

import subprocess,sys,shutil,base64
from PIL import Image
ff=shutil.which('ffmpeg') or str(next(Path('../reel-tools/imageio_ffmpeg/binaries').glob('*.exe')))
d=Path('dist/client')
files=sorted(src.glob('*.zip'))
lock=Path('approved.json')
if not lock.exists():
 assert len(files)==54
 lock.write_text(json.dumps({f'K{i:03}':[p.stem[15:],hashlib.sha256(p.read_bytes()).hexdigest() if i not in {2,4,8,9,10,12,14,17,24,30,47,48,50,53} else None] for i,p in enumerate(files,1)},ensure_ascii=False,indent=1),'utf8')
approved=json.loads(lock.read_text('utf8'))
lookup={hashlib.sha256(p.read_bytes()).hexdigest():p for p in files}
sheet=Image.new('RGB',(960,1080))
j=0
for key,(title,h) in approved.items():
 if not h:continue
 z=zipfile.ZipFile(lookup[h])
 def get(ext):return next(z.read(n) for n in z.namelist() if n.endswith(ext))
 v=d/(key+'.mp4')
 subprocess.run([ff,'-loglevel','error','-y','-i','pipe:0','-c','copy','-movflags','+faststart',str(v)],input=get('.mp4'),check=True)
 im=d/(key+'.jpg')
 if not im.exists():
  subprocess.run([ff,'-loglevel','error','-ss','1.8','-i',str(v),'-frames:v','1','-vf','scale=432:-2','-q:v','3',str(im)],check=True)
 a=Image.open(im)
 a.thumbnail((120,216))
 sheet.paste(a,(j%8*120,j//8*216))
 j+=1
 html=get('.html').decode('utf8')
 html=re.sub(r'@import url\([^;]*?\);','',html)
 html=re.sub(r'<script[^>]+src="https://([^"]+)"[^>]*></script>',lambda m:'<!--'+{'cdn.tailwindcss.com':'tailwind','cdn.jsdelivr.net':'chart','unpkg.com':'lucide'}[m[1].split('/')[0]]+'-->',html)
 html=html.replace('localStorage','episodeStorage')
 html=html.replace('<head>',"""<head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:; script-src 'unsafe-inline' 'unsafe-eval'; font-src data:; base-uri 'none'; form-action 'none'"><script>const episodeStorage={getItem(k){return this[k]??null},setItem(k,v){this[k]=v},removeItem(k){delete this[k]}}</script>""",1)
 assert 'Content-Security-Policy' in html
 (d/(key+'.js')).write_text("lesson('"+base64.b64encode(html.encode()).decode()+"')",'utf8')
sheet.save('../check.jpg')
for name in ['tailwind','chart','lucide']:
 b=Path('vendor',name+'.js').read_bytes()
 (d/(name+'.js')).write_text('libs.'+name+'="'+base64.b64encode(b).decode()+'"','utf8')
print(j)
brief={
2:'一項少見事件即使通過初步檢驗，仍可能是誤判。貝氏思維提醒我們，解讀新證據前要先看事件本來有多常見。',
4:'冷氣會比較室溫與設定溫度，再調整冷房強度。這種用結果修正下一步的過程，就是回饋控制。',
8:'每天都一樣的天氣預報，通常帶來很少新消息。資訊熵描述的是得知結果前，平均有多少不確定性。',
9:'一個和弦裡可以同時聽到好幾個音。傅立葉轉換把隨時間變化的聲音，換成各種頻率的組成。',
10:'兩間店決定營業時間時，都要考慮對方的選擇。當任何一方單獨改變都無法讓自己更好，就達到了納許均衡。',
12:'少數車站串起大量路線，多數車站只有幾條連線。複雜網路研究這些連結如何影響整體的運作。',
14:'在旋轉的遊樂設施上看一顆直線滾動的球，路徑看起來會彎曲。科氏力就是在旋轉座標中描述這種現象的方式。',
17:'只訪問成功的創業者，會漏掉做過相同選擇卻失敗的人。倖存者偏差的關鍵，在於誰沒有出現在樣本裡。',
24:'一份文稿經過作者、編輯與校對，仍可能留下錯字。瑞士乳酪模型用重疊的孔洞描述多道檢查同時漏失的情形。',
30:'把篩選標準放寬，通常會找出更多正例，也會增加誤報。ROC 曲線把不同門檻下的兩種比例畫在同一張圖上。',
47:'當幾份會議紀錄互相矛盾，大家如何取得一致結論？分散式系統也面臨類似問題，這就是共識研究的起點。',
48:'影片裡車輪看似倒轉，是時間取樣造成的錯覺。離散畫面有時能對應到不只一種真實運動。',
50:'數位錄音用一連串數字表示連續聲波。取樣定理說明，對頻寬有限的訊號，取樣頻率與可還原的細節有什麼關係。',
53:'救護車駛過時，耳中的音調從高變低。聲源和聽者相對運動，會改變聽者接收到的頻率。'}
ew="""軟體更新的節奏|同一台裝置更新後，功能也可能改變。軟體版本紀錄讓人能追溯一項功能從何時開始出現。
衛星導航與生活|從地圖定位到公車到站時間，許多日常服務都依賴一致的時間與位置資訊。
類比世界與數位晶片|聲音和光線連續變化，電腦卻以數字工作。轉換晶片是這兩個世界之間的橋梁。
微波與電磁頻譜|微波和可見光都是電磁波。它們在頻譜上的位置不同，與物質互動的方式也不同。
環境中的無線電波|城市中的廣播和無線網路共同構成看不見的電磁環境。不同地區的使用情形反映人口與產業分布。
方向與角度|地圖上兩條線的夾角描述方向差異。說明方向時，先約定基準才有共同語言。
衛星通訊的距離|海上與偏遠地區難以鋪設纜線，衛星讓相隔很遠的社群也能交換資訊。
訊號與資料倫理|裝置產生的資料有時會透露使用習慣。資料能保存多久、誰能讀取，都是隱私議題。
距離與無線服務|從家中的藍牙耳機到跨洋通訊，不同距離的需求催生了不同規模的網路。
海上通訊史|遠洋航行曾讓船員離家數月而音訊全無。無線通訊改變了海上生活和船岸聯繫。
看不見的紅外光|紅外光位於可見紅光之外。天文學家利用它研究被塵埃遮蔽的恆星形成區。
無線電的公共秩序|廣播、交通和緊急服務都需要頻譜。協調使用權是跨國通訊能長期運作的基礎。
光速與通訊延遲|即使訊息以光速傳遞，從地球到月球仍需要一秒多。距離使即時對話出現停頓。
遙測影像的來源|地球觀測影像可能來自不同儀器。了解資料來源，是解讀影像的第一步。
影像中的二維空間|一張影像有行與列。每個格子的數值代表什麼，取決於資料如何定義。
雙向通訊|對講機要輪流說話，電話則允許雙方同時交談。使用者感受到的是兩種不同的溝通節奏。
波長與尺度|同樣一座橋，面對細小水波和長浪會呈現不同景象。波長提供了比較尺度的方式。
原子與量子感測|原子的能量狀態並非任意連續變化。量子計量學利用可重現的物理性質建立測量標準。
從太空觀察地球|衛星讓研究者能從一致的視角記錄海岸線變化，並比較多年來的差異。
微波光子學|光纖承載的資訊可以來自無線通訊。微波光子學連結光學與電子工程兩個領域。
衛星與洪水紀錄|洪水前後的地表影像能幫助研究人員整理淹水範圍，建立長期災害紀錄。
人工智慧與資料分類|把大量資料分成幾類，首先要定義類別。分類結果也會受到訓練資料代表性的影響。
遙測影像與水域|湖泊面積會隨降雨和用水改變。不同季節的影像提供觀察水資源變化的線索。
里德堡原子|電子處於很高激發態的原子稱為里德堡原子。它們特殊的尺度引起量子物理學家的興趣。
地球影像中的紋理|森林、農田和街區各有不同的空間紋理。影像上的圖案需要配合地面資料解讀。
衛星與冰川變化|冰川邊界每年都可能移動。長期觀測比單張照片更能呈現變化趨勢。
軌道與觀測週期|人造衛星沿軌道繞行地球。重複觀測留下的時間序列，可以記錄一地的季節變化。
衛星影像的色彩|衛星圖上的顏色未必是肉眼看到的顏色。圖例會說明每種顏色所對應的數值。
時間序列與取樣|每小時記一次溫度，得到的是一天中的離散紀錄。兩次紀錄之間仍可能出現短暫波動。
太空觀測與農業|從播種到收成，同一片農田的地表特徵會持續改變。衛星紀錄讓農業研究有了更大的視野。
數位紀錄與可信度|數位檔案可以被複製。保留來源、日期和編輯紀錄，有助於釐清資料的來歷。
光纖中的資訊|光纖讓光沿著纖細的玻璃傳播。海底光纜把這項技術帶到跨洲通訊。
低頻與高頻|頻率描述每秒重複幾次。從低沉的鼓聲到尖細的笛聲，聲音提供了直覺的例子。
天線尺寸的物理限制|手機越做越小，內部空間也更珍貴。天線研究探討尺寸、頻寬與效率之間的取捨。
日常生活中的共振|鞦韆有自己的擺動節奏。許多物理系統也具有偏好的振動頻率，這是理解共振的起點。
頻段的命名|長波、中波與短波是廣播史上常見的名稱。它們反映了人們用波長描述頻譜的習慣。
影像解析度與細節|放大照片能讓像素更顯眼，卻不能憑空找回原本沒記錄的細節。解析度決定可分辨的尺度。
衛星下的城市擴張|把不同年代的城市邊界疊在地圖上，就能觀察住宅區和交通建設如何向外延伸。
訊號中的缺失資料|一段錄音中途缺了幾秒，空白不代表現場安靜。資料缺失和測量值為零有不同意義。
地表變形與地質研究|地震、地下水抽取和火山活動都可能改變地表高度。長期地表紀錄能補充地面測量。
波與物體的尺度|光照到細小水滴會向不同方向散開。物體尺寸與波長的關係，是研究散射的重要線索。
空拍與衛星視角|飛機和衛星從不同高度記錄地表。研究者會依照題目選擇適合的空間範圍與觀測時間。
無線電波的歷史|早期無線電把電報帶離實體線路。後來廣播興起，讓同一段聲音能傳到許多家庭。
地球觀測與隱私|公開地理影像可能包含住家或社區活動。資料開放也需要考慮當地居民的權益。
陣列與集體測量|天文學家常用多座望遠鏡共同觀察天空。陣列的概念是讓多個觀測單元參與同一次研究。
公尺與波長|波長是相鄰兩個波峰之間的距離。聲波和光波都能用長度單位描述這項性質。
皮秒有多短|一皮秒是萬億分之一秒。如此短的時間單位，讓科學家能描述分子尺度的快速變化。
通訊中的回音|視訊會議裡聽到自己的聲音，往往讓人難以繼續說話。回音是通話品質研究的日常例子。
分散式協作|一張全球氣象圖來自各地測站的共同紀錄。時間和單位一致，資料才容易放在一起比較。
遙測資料的使用責任|地理資料可以服務防災與環境研究。使用前需要理解授權條件和資料原本的蒐集目的。
地球觀測與森林|森林面積的變化不一定代表永久消失。季節、採伐與復育都會影響影像中的景觀。
衛星與海岸線|潮汐會讓同一片沙灘看起來忽大忽小。比較海岸線前，需要了解影像拍攝時的環境。
米波與廣播文化|以公尺描述波長的無線電波也出現在日常廣播中。廣播電台曾是地方新聞的重要來源。
邊緣運算|手機可以在裝置上直接整理照片。把部分運算留在資料產生的地方，是邊緣運算的日常例子。
無線網路與數位信任|連線能力和資料使用權是兩件事。服務提供者需要清楚說明資料由誰管理。
開放衛星資料|公共地球觀測計畫讓學校與研究者也能取得長期影像。引用時應保留資料集名稱與版本。
模型與版本管理|資料集或模型更新後，相同輸入可能產生不同結果。版本紀錄讓研究者能重新檢視舊結果。
電磁相容與共用環境|家電和無線裝置常在同一個房間運作。電磁相容研究關心不同設備能否在共用環境中正常工作。"""
stamps=Path('timestamps.json')
if not stamps.exists() or len(json.loads(stamps.read_text()))<112:
 stamps.write_text(json.dumps([p.stem[:14] for p in files+sorted((src.parent/'ew').rglob('*.zip'))]))
times=json.loads(stamps.read_text())
rows=[]
for key,(title,h) in approved.items():
 i=int(key[1:])
 cat=next((k for k,ids in {'心理與學習':[7,11,17,18,29,33,35,37,41],'自然科學':[6,14,15,20,23,31,32,34,39,40,53,54],'經濟與決策':[3,5,10,13,16,19,22,26,36,38],'工程與資訊':[4,8,9,12,21,24,25,30,47,48,49,50]}.items() if i in ids),'數學與統計')
 rows.append([key,title,cat,'' if h else brief[i]])
for i,line in enumerate(ew.splitlines(),1):
 title,desc=line.split('|')
 rows.append([f'EW{i:03}',title,'電磁與科技',desc])
for row,stamp in zip(rows,times):row.append(stamp)
assert len(ew.splitlines())==58
import html
for i,p in enumerate(sorted(src.glob('*.zip')),1):
 if i not in [2,4,8,9,10,12,14,17,24,30,47,48,50,53]:continue
 z=zipfile.ZipFile(p)
 t=next(z.read(n).decode() for n in z.namelist() if n.endswith('.html'))
 lines=[html.unescape(re.sub(r'<[^>]*>','',x)).strip() for x in re.findall(r'<p\b[^>]*>(.*?)</p>',t,re.S)]
 lines=[re.sub(r'\s+',' ',x) for x in lines if len(x)>46 and not re.search('雷達|武器|砲|軍|彈|戰機|攻擊|戰爭|干擾|敵|防空|戰術|空戰|擊落|轟炸|裝甲|駭客|飛控|射擊|戰場|電戰|入侵|戰鬥|攔截|盲速|盲區|匿蹤|欺騙|戰艦|戰車|艦|戰略|飛行員|電子戰|按下|滑桿|拖曳|點擊|下方|上圖|下圖|切換',x)]
 pick={2:[1,2,4],4:[1,2,4,5,6],8:[0,1,2,3],9:[0,1,3],10:[3,0,1],12:[2],14:[0,3,4],17:[3,4],24:[0,1,2,4],30:[6,7],47:[0,2],48:[3,4,7],50:[1],53:[1,5]}[i]
 rows[i-1].append([lines[n] for n in pick])
(d/'catalog.js').write_text('const catalog='+json.dumps(rows,ensure_ascii=False),'utf8')

