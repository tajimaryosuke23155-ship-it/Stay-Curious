export const state = {
  currentUser: null,
  currentDeck: null,
  isDeckOwner: false,
  isCurrentDeckSaved: false,
  selectedCardType: 'basic',
  currentCards: [],
  weakCards: [],
  starredCardIds: new Set(),
  studyOptions: {
    shuffle: false,
    reverse: false,
    threeWayPair: 'ab' // 'ab' | 'ac' | 'bc'
  },
  studyContext: 'deck', // 'deck' または 'folder'
  studyActivityType: 'study', // 'study' または 'test'
  studyScope: 'all', // 'all' | 'starred' | 'weak'
  studySourceCards: [], // 現在の学習セッションの母集団（全カード）
  studyQueue: [],
  studyHistory: [],
  lastUndoDirection: null,
  currentStudyIndex: 0,
  isWeakReviewMode: false,
  studyModeLabel: '全問学習',
  studySessionStats: {
    correctCount: 0,
    wrongCards: []
  },
  profileCache: {},
  currentClass: null,
  currentFolder: null,
  folderAllCards: [],
  folderWeakCards: []
};
