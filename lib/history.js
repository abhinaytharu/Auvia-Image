window.PV = window.PV || {};

window.PV.History = function (maxSize) {
  this.maxSize = maxSize || 30;
  this.undoStack = [];
  this.redoStack = [];
  this.dirty = false;
};

window.PV.History.prototype = {
  push(command) {
    this.undoStack.push(command);
    if (this.undoStack.length > this.maxSize) this.undoStack.shift();
    this.redoStack = [];
    this.dirty = true;
  },
  undo() {
    const cmd = this.undoStack.pop();
    if (!cmd) return false;
    cmd.undo();
    this.redoStack.push(cmd);
    return true;
  },
  redo() {
    const cmd = this.redoStack.pop();
    if (!cmd) return false;
    cmd.redo();
    this.undoStack.push(cmd);
    if (this.undoStack.length > this.maxSize) this.undoStack.shift();
    return true;
  },
  canUndo() { return this.undoStack.length > 0; },
  canRedo() { return this.redoStack.length > 0; },
  markClean() { this.dirty = false; },
  isDirty() { return this.dirty; }
};
