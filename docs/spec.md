# MEMOBUTTON — Product Requirements Document

Product category: AI-powered wearable visual memory assistant
Platform: Mobile-first website / Progressive Web App (PWA)
Primary device: Android smartphone
Camera source: Smartphone camera initially, wearable camera integration later
Primary objective: Help users remember where they placed their belongings through continuous visual observation, intelligent scene understanding and searchable visual memories.

(User-provided PRD — transcribed verbatim. Status: design target, not a shipped system.)

## 1. PRODUCT VISION

MEMOBUTTON is an AI-powered visual memory system that observes the user's surroundings, understands objects and complete scenes, remembers where objects were seen, and helps users find them later.

It should not simply detect objects and display labels. It should understand what it is looking at, how objects are related to each other, what purpose an object or arrangement serves, and how the surroundings change over time.

Example: a camera seeing a cupboard-like structure with books at multiple levels should identify it as a BOOKSHELF, not a cupboard, chair or table. A table with dining chairs, fruit and other dining objects should be recognised as a DINING TABLE or DINING AREA. Flowers attached to a door form a FLORAL DOOR DECORATION rather than unrelated flowers and door.

The system must understand both the complete scene and its individual components.

## 2. MAIN OBJECTIVES

1. Access the phone's live camera.
2. Continuously observe the surroundings while observation is enabled.
3. Identify everyday objects intelligently.
4. Understand complete scenes and their context.
5. Identify individual objects, including small belongings.
6. Understand spatial relationships between objects.
7. Track objects across different camera frames.
8. Work in shaky and unstable camera environments.
9. Save object sightings with timestamps and visual evidence.
10. Allow users to search for previously seen belongings using natural language.
11. Avoid incorrect identification and fabricated memories.
12. Learn from user corrections without generalising incorrectly.

## 3. LIVE CAMERA SYSTEM

- Start / pause / resume camera.
- Switch between front and rear cameras.
- Display live video.
- Display camera status and resolution.
- Capture individual frames.
- Automatically analyse useful frames.
- Support mobile Chrome on Android.
- Work through an HTTPS-hosted website.
- Handle camera permission errors properly.

Continuous observation: receive frames continuously, assess frame quality, select useful frames, analyse important frames with AI, track objects across consecutive frames, update memories when new evidence is available.

## 4. ADVANCED AI SCENE UNDERSTANDING

The AI must analyse shape/structure, size/appearance, material/characteristics, surrounding objects, object arrangement, environmental context, common real-world uses, relationships between objects, and information across multiple frames.

A. Bookshelf recognition: tall furniture structure with several horizontal levels and books arranged inside it → Main object: bookshelf. Relationships: books inside bookshelf, decorative objects on shelves, bookshelf beside wall. Must not classify as chair/table/generic cupboard.
B. Dining table recognition: table + dining chairs + fruits on top + plates/dining objects + clothes temporarily placed → Main scene: dining table / dining area. Fruits on table, clothes on table, chairs around table. The table can still be a dining table even with clothes on it.
C. Decoration recognition: flowers attached to a door → floral door decoration; decorative lights around a mirror → illuminated mirror decoration; photo frames on a wall → wall photo display; decorative items on a shelf → shelf decoration; artificial flowers in a vase → flower arrangement. Which decorations belong to which larger object or arrangement must be understood.
D. Furniture recognition: beds, pillows, sofas, chairs, dining tables, study tables, bookshelves, cupboards, wardrobes, cabinets, drawers, side tables. Distinguish similar-looking furniture through structural features and context (study vs dining table).
E. Personal belongings recognition: wallets, keys, mobile phones, bags, bottles, books, notebooks, clothes, shoes, watches, headphones, chargers, remote controls, small accessories. Open-vocabulary recognition; if an object cannot be reliably identified, save it as an unidentified object rather than inventing a name.

## 5. COMPLETE SCENE UNDERSTANDING

Level 1: identify each visible object separately (blue bottle, notebook, chair, pillow, bag).
Level 2: collective scene understanding ("The room contains a study area. A notebook and blue bottle are placed on the study table. A chair is positioned in front of the table. A bag is beside the chair."). Both levels retained; individual object identities must not be lost.

## 6. SPATIAL RELATIONSHIP UNDERSTANDING

Categories: ON, UNDER, INSIDE, BESIDE, ABOVE, BELOW, IN FRONT OF, BEHIND, ATTACHED TO, NEAR, AROUND, HANGING ON. Store relationships as structured information, not only descriptive paragraphs.

## 7. SHAKEY CAMERA AND UNSTABLE ENVIRONMENT HANDLING

- Motion detection (image movement + IMU where available)
- Blur assessment (avoid blurry frames as the only evidence)
- Intelligent frame selection
- Visual stabilisation / motion compensation where possible
- Object tracking across consecutive frames
- Changing viewpoint understanding (same bookshelf from front vs side)
- Partial visibility (retain identity when covered)
- Uncertainty management (wait for clearer frame)
- Distinguish real movement vs camera movement vs object hidden vs object disappearing. Camera viewpoint change must not be interpreted as object movement.

## 8. TEMPORAL MEMORY AND OBJECT IDENTITY

Remember objects across time. Every tracked object has: unique internal ID, object name, visual characteristics, last observed timestamp, last observed scene, spatial relationships, previous sightings, supporting image evidence, identification status. Object identity must not change randomly between frames.

## 9. ACCURACY AND CONFIDENCE REQUIREMENTS

Target ~80–90% accuracy on a clearly defined test set (a development target, not a guaranteed claim).
Confidence per identification, based on model calibration and evaluation, not arbitrary scores.
Three statuses: VERIFIED (multiple reliable signals), NEEDS VERIFICATION (plausible, more evidence required), UNIDENTIFIED (cannot reliably determine).
Accuracy evaluation: bookshelves/cupboards, dining/study tables, clothing/pillows, bags/bottles, decorative arrangements, small belongings, similar-looking furniture, partially hidden objects, shaky/blurred footage, different lighting. Measure object recognition precision/recall, false-positive rate, scene classification accuracy, relationship accuracy, tracking consistency, performance under motion/blur.

## 10. PERSONAL LEARNING AND CORRECTIONS

Users can correct the AI (e.g. "No, this is my bag"). The system must save the correction, associate it with relevant visual evidence, improve recognition of that particular object, use the correction in future sightings, and avoid applying the correction to every visually similar object.

## 11. VISUAL MEMORY DATABASE

Per sighting record: Object ID, name, description, timestamp, scene ID, image evidence, spatial relationships, previous sightings, last observed location, confidence and verification status. Never claim to know the current location of an object if it was not observed there.

## 12. NATURAL LANGUAGE SEARCH

User can ask: "Where is my blue bottle?" / "Where did I last see my wallet?" / "Where did I keep my shoes?" / "Did I see my keys today?" / "When did I last see my headphones?"
Example response: "Your blue bottle was last seen at 1:23 PM on the dining table, beside a fruit bowl." Display relevant image, timestamp, scene description, nearby objects, verification status. If no reliable sighting exists, say so clearly.

## 13. WEBSITE INTERFACE

Modern, clean, premium, easy to use.
Main dashboard: live camera preview, start/pause observation, camera switching, AI analysis status, latest recognised scene, recently identified objects, recent visual memories.
Live analysis screen: live feed, identified objects, scene description, spatial relationships, verification status, latest analysis timestamp, simple bounding boxes/overlays.
Memory screen: saved objects, last-seen times, images, previous sightings, search.
AI correction screen: correct object names, confirm identifications, mark uncertain results, teach the system about personal belongings.
Settings: camera settings, observation controls, storage management, privacy controls, local/cloud processing selection, data deletion, recording indicator settings.

## 14. AI TECHNICAL ARCHITECTURE

Object detection and open-vocabulary recognition: Grounding DINO, OWL-ViT, YOLO-World. Segmentation: SAM or mobile-compatible alternative. Scene understanding: capable vision-language model. Object tracking: ByteTrack/BoT-SORT or alternative. Motion analysis: optical flow, blur assessment, IMU. Memory: structured database, visual embeddings, semantic search, timestamp retrieval.

Pipeline: Camera → Frame quality assessment → Frame selection → Object detection → Scene understanding → Spatial relationships → Object tracking → Verification → Memory database → Natural-language search.
Hybrid approach allowed; local processing prioritised. If cloud processing is used, obtain explicit user consent before sending private camera images. Never upload footage silently.

## 15. PERFORMANCE REQUIREMENTS

Test on actual Android phones: camera startup reliability, processing speed, AI response time, memory, battery, device heating, frame selection quality, recognition consistency, storage. Adapt processing frequency under heavy load. Continuous observation ≠ continuous high-resolution inference on every frame.

## 16. PRIVACY AND SECURITY

Essential. Visible camera-active indicator; easy pause; clear consent before recording other people; no hidden recording; no silent cloud uploads; secure storage; user-controlled deletion; clear explanation of what is stored and where; no unnecessary audio recording.

## 17. DEVELOPMENT PRIORITIES

Stage 1 — working camera. Stage 2 — real AI recognition. Stage 3 — advanced scene intelligence. Stage 4 — motion and tracking. Stage 5 — visual memory. Stage 6 — personal learning.

## 18. ACCEPTANCE TESTS

1. Bookshelf with books → bookshelf.
2. Dining table recognised even when clothes are on it.
3. Chairs and fruit identified around/on the dining table.
4. Flowers attached to a door → decoration arrangement.
5. Pillows distinguished from clothes and beds.
6. Bags not confused with laptops.
7. Individual objects identified within a complete scene.
8. ON, UNDER, INSIDE, BESIDE, ATTACHED TO understood.
9. Object identity maintained when camera changes angle.
10. No false identification from severely blurred frames.
11. Useful info recovered after camera movement.
12. Correct timestamp and visual evidence saved.
13. Natural-language searches answered using actual saved memories.
14. Honest admission when an object cannot be identified reliably.

## 19. ABOUT THE PRODUCT (from the founder)

A small fashionable product (a wearable camera fitted in the user's clothes) that passes what it sees to the website/app; the site scans, identifies and stores objects; the user searches the website to locate them.

## 20. AUTOMATIC OBJECT MOVEMENT DETECTION AND LOCATION UPDATING

MEMOBUTTON must continuously update an object's last-seen location when it detects the same object moved to a different location. Never show an outdated location when newer reliable visual evidence is available.

Example: bottle seen on table 1:35 PM → verified sighting; seen on bed 2:00 PM → AI recognises same bottle (colour, shape, size, distinctive features, embeddings, tracking, previous sightings, scene context), determines location changed, updates latest location automatically, preserves previous sighting in history. Updated memory: previous location table 1:35 PM, latest location bed 2:00 PM, both verified. Search: "Where is my blue bottle?" → "Your blue bottle was last seen on the bed at 2:00 PM." Show latest image; do not answer "on the table" just because that was the first recorded location.

A. Persistent object identity — same bottle across scenes/angles = one identity (Object ID 001).
B. Automatic location updates — latest verified location + complete historical sightings; new sightings never erase history.
C. Handling uncertain matches — do not merge identities when uncertain; mark uncertain or create a provisional identity.
D. Objects disappearing — retain "last seen on the table at 1:35 PM"; only a new reliable sighting updates location.
E. Multiple sightings — same object repeatedly in same location → update latest observation time without duplicate objects; across rooms → record new scene, preserve previous location history.
F. Database structure: persistent ID, name, visual identity features, latest verified location, latest verified timestamp, latest supporting image, previous locations, complete sighting history, object-matching status, verification status.
G. Latest reliable sighting always wins in search. Distinguish last-seen location from current physical location. Never claim current physical location when the camera has not confirmed it.

Final expected behaviour: MEMOBUTTON maintains a continuously updated visual memory of belongings, recognising when they move, updating their latest known locations and preserving their complete movement history.
