"""Tiny demo book (original text written for this project) + gold annotations for the evaluation harness."""
SAMPLE_META = {"book_id": "lantern-house", "title": "The Lantern House Affair", "author": "Demo Author",
               "genre": "mystery", "language": "en", "parts": [[1, 4], [5, 8]]}

SAMPLE_TEXT = """
Chapter 1
The storm reached Lantern House an hour before Inspector Mara Voss did. She arrived at midnight, soaked through, and found the great hall crowded with frightened servants. Edmund Hale, the owner of the house, lay dead in his study. Dr. Julian Pell, the family physician, knelt beside the body and said that Hale had been poisoned. The study door had been locked from the inside, and the only key hung on the belt of Tobias Wren, the butler. Clara Hale, the dead man's wife, sat by the fire and would not speak. Voss noticed a brandy glass on the desk and a smear of ink across the blotter. She ordered that nobody leave the house until morning. Outside, the lantern above the gate swung wildly in the wind.

Chapter 2
At dawn Voss began to question the household. Tobias Wren insisted that he had locked the study at ten o'clock and had not opened it again. Lydia Marsh, the secretary, grew nervous and claimed she had spent the entire evening in the library. Oliver Hale, the nephew, argued bitterly with Voss about his uncle's will and demanded to know who would inherit the house. Clara Hale said her husband had been receiving threatening letters for weeks. Voss searched the study and discovered a torn letter hidden in the fireplace ashes. She also found a muddy footprint beneath the study window, although the window was latched. Dr. Pell offered to help and told Voss that Hale had complained of headaches since spring. Voss thanked him and quietly noted that nobody had mentioned a visitor.

Chapter 3
Marlow is a quiet village at the edge of the marsh, and Voss walked there on the third morning because she wanted air. The road ran beside a slow river, and the willows along its banks were just beginning to turn yellow. Children played near the old stone bridge while a baker carried trays of warm bread to the inn. The villagers had kept a lantern burning above the gate of Lantern House for two hundred years, and every grandmother in Marlow had a story about it. Voss took tea at the inn and listened to the landlady describe the autumn fair, the price of wool, and the long rains of the previous year. The church bell rang twice. A cat slept on the windowsill while the landlady talked about her sister's garden and the new schoolmaster. Voss finished her tea, bought a small loaf of bread, and walked back along the river as the afternoon light faded.

Chapter 4
Back at the house Voss pieced together the torn letter on the library table. It was a demand for money, signed only with a drawing of a lantern, and it threatened to expose a secret from Hale's past. Lydia Marsh's alibi collapsed when the gardener testified that he had seen her crossing the lawn at ten o'clock. Lydia broke down and admitted that she had gone to meet someone, but she refused to say whom. Clara Hale grew close to Dr. Pell during these days and told him that she trusted him more than anyone in the house. Oliver Hale quarreled with Clara about money and stormed out of the room. Voss suspected that the blackmailer was someone who lived inside Lantern House. That night she found the study window unlatched once again.

Chapter 5
Dr. Pell's tests showed that the poison had been placed in the brandy decanter, not in the glass. Tobias Wren admitted that he had refilled the decanter on Hale's orders just before dinner. Voss asked who else had touched the decanter, and Tobias named Lydia Marsh and Clara Hale. During the night someone cut the telephone line, and Oliver Hale vanished from his room. Voss found his coat in the garden and a ledger in his drawer that recorded enormous gambling debts. She now regarded Oliver as her chief suspect. Clara begged Voss to find him alive, and Dr. Pell comforted her in the hall. A warning was pinned to Voss's door that read: leave this house before the lantern goes out.

Chapter 6
Oliver Hale was found alive at the harbour, hiding in a fisherman's shed. He confessed that he owed money to a moneylender in the city, but he swore that he had not killed his uncle. Voss believed him because the ledger showed that Oliver needed Hale alive until the will was signed. Clara learned of the debts and broke with Oliver, declaring that she never wanted to see him again. Lydia Marsh finally revealed that the person she had met in the garden was Dr. Pell, who had asked her to say nothing. Voss then discovered that Hale had planned to change his will on Monday and had accused someone of stealing from the household. The lawyer confirmed that Hale had been furious about missing money.

Chapter 7
Voss realised that the poison could only have come from one place, the black medical bag that never left Dr. Pell's side. She confronted him in the library with Tobias and Clara as witnesses. Pell confessed that Hale had discovered he was forging prescriptions and selling the drugs in the city. He had poisoned the brandy decanter to keep his secret, and he had written the blackmail letters to throw suspicion on the household. Clara, who had trusted him, stared at him in horror. Pell seized a candlestick and fled toward the cellar, where Voss caught him after a violent struggle. The truth explained the footprint, the torn letter, and the cut telephone line.

Chapter 8
Pell was arrested at dawn and taken to the county prison. Clara inherited Lantern House and dismissed the lawyers who had once wanted to sell it. Oliver Hale came back to the house and begged Clara's forgiveness, and she agreed to speak with him again after the funeral. Tobias Wren retired after forty years of service and left the keys on the hall table. Voss wrote her final report and drove away on a bright cold morning. Behind her, Clara stood beneath the gate and put out the lantern for the first time in two hundred years.
"""

# gold reference summaries (hand-written) keyed by boundary chapter
GOLD_SUMMARIES = {
    5: "Inspector Mara Voss arrives at Lantern House where Edmund Hale has been found poisoned in his locked study. Questioning "
       "the household, she finds a torn blackmail letter and a footprint under a latched window, and Lydia Marsh's alibi collapses. "
       "Dr. Pell's tests show the poison was in the brandy decanter that Tobias Wren refilled. Oliver Hale vanishes after the "
       "telephone line is cut, leaving a ledger of gambling debts, and Voss is warned to leave the house.",
    8: "Inspector Mara Voss investigates the poisoning of Edmund Hale at Lantern House. A torn blackmail letter, a footprint and "
       "the decanter point to the household; Oliver Hale vanishes with gambling debts but is found and cleared. Voss realises the "
       "poison came from Dr. Pell's medical bag; Pell confesses that Hale had discovered his prescription forgery, and he is arrested. "
       "Clara inherits the house, reconciles with Oliver and puts out the lantern.",
}
# key events per chapter: each is a list of keyword stems; coverage = event counted if >=60% of keywords occur in the summary
GOLD_EVENTS = {
    1: [["poison", "hale", "study"]], 2: [["torn", "letter"], ["footprint"]], 3: [],
    4: [["lydia", "alibi"], ["blackmail"]], 5: [["decanter", "poison"], ["oliver", "vanish"], ["telephone"], ["warning"]],
    6: [["oliver", "cleared", "harbour"], ["clara", "oliver", "break"]],
    7: [["pell", "confess"], ["forg"], ["bag"]], 8: [["pell", "arrest"], ["clara", "inherit"], ["lantern"]],
}
GOLD_CHARACTERS = ["Voss", "Hale", "Pell", "Clara", "Tobias", "Lydia", "Oliver"]
# genre (mystery)-salient items: clues / suspects / evidence that a mystery summary should keep
GOLD_GENRE_ITEMS = {"clue": ["torn", "footprint", "decanter", "ledger", "telephone"], "suspect": ["lydia", "oliver", "tobias", "alibi"]}
