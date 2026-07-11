#!/bin/bash
cd "$(dirname "$0")"
SCRIPTPATH="/Users/gjacquemin/Documents/Bricolages/Scripts/massive"
RUNPATH="`pwd`"

node "$SCRIPTPATH/massive.js" "$RUNPATH"
read -n 1 -s -r -p "Press any key to continue"